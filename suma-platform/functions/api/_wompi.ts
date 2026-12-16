// ============================================================
// SUMA ERP — Helper Wompi + Supabase para Cloudflare Pages Functions
// ------------------------------------------------------------
// En Cloudflare, las variables de entorno llegan por context.env (no por
// process.env). Este helper recibe `env` y expone utilidades de Wompi y un
// mini cliente REST de Supabase con service_role (sin SDK).
//
// Variables (en Cloudflare Pages → Settings → Environment variables):
//   VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//   WOMPI_PUBLIC_KEY, WOMPI_PRIVATE_KEY, (opcional) WOMPI_BASE_URL
//   RESEND_API_KEY, (opcional) RESEND_FROM_EMAIL, (opcional) CRON_SECRET
// ============================================================

export interface Env {
  VITE_SUPABASE_URL?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  WOMPI_PUBLIC_KEY?: string;
  WOMPI_PRIVATE_KEY?: string;
  WOMPI_BASE_URL?: string;
  WOMPI_EVENTS_SECRET?: string;
  WOMPI_INTEGRITY_SECRET?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  CRON_SECRET?: string;
  [k: string]: string | undefined;
}

export function json(status: number, obj: unknown): Response {
  return new Response(JSON.stringify(obj), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

export function wompiBase(env: Env) {
  return (env.WOMPI_BASE_URL || 'https://production.wompi.co/v1').replace(/\/$/, '');
}
export function wompiConfigured(env: Env): boolean {
  return Boolean(env.WOMPI_PUBLIC_KEY && env.WOMPI_PRIVATE_KEY);
}

export async function getAcceptanceToken(env: Env): Promise<string> {
  const res = await fetch(`${wompiBase(env)}/merchants/${env.WOMPI_PUBLIC_KEY}`);
  if (!res.ok) throw new Error('No se pudo obtener el token de aceptación de Wompi.');
  const data = await res.json();
  const token = data?.data?.presigned_acceptance?.acceptance_token;
  if (!token) throw new Error('Respuesta de Wompi sin acceptance_token.');
  return token;
}

export async function tokenizeCard(env: Env, card: {
  number: string; cvc: string; exp_month: string; exp_year: string; card_holder: string;
}): Promise<{ token: string; brand: string; last_four: string }> {
  const res = await fetch(`${wompiBase(env)}/tokens/cards`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WOMPI_PUBLIC_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(card),
  });
  const data = await res.json();
  if (!res.ok || data?.status === 'ERROR') {
    throw new Error(data?.error?.messages ? JSON.stringify(data.error.messages) : 'Tarjeta rechazada por Wompi.');
  }
  return { token: data?.data?.id, brand: data?.data?.brand ?? '', last_four: data?.data?.last_four ?? '' };
}

export async function createPaymentSource(env: Env, args: {
  cardToken: string; customerEmail: string; acceptanceToken: string;
}): Promise<string> {
  const res = await fetch(`${wompiBase(env)}/payment_sources`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WOMPI_PRIVATE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'CARD', token: args.cardToken,
      customer_email: args.customerEmail, acceptance_token: args.acceptanceToken,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data?.data?.id) throw new Error(data?.error?.reason || 'No se pudo crear la fuente de pago en Wompi.');
  return String(data.data.id);
}

export async function chargePaymentSource(env: Env, args: {
  paymentSourceId: string; amountCOP: number; customerEmail: string; reference: string;
}): Promise<{ id: string; status: string }> {
  const acceptance = await getAcceptanceToken(env);
  const res = await fetch(`${wompiBase(env)}/transactions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WOMPI_PRIVATE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount_in_cents: Math.round(args.amountCOP * 100),
      currency: 'COP', customer_email: args.customerEmail,
      payment_source_id: Number(args.paymentSourceId), reference: args.reference,
      acceptance_token: acceptance, payment_method: { type: 'CARD', installments: 1 },
    }),
  });
  const data = await res.json();
  if (!res.ok || !data?.data?.id) throw new Error(data?.error?.reason || 'Wompi rechazó la transacción.');
  return { id: String(data.data.id), status: String(data.data.status) };
}

/** Mini cliente REST de Supabase con service_role (sin SDK). */
export function sb(env: Env) {
  const url = (env.VITE_SUPABASE_URL || env.SUPABASE_URL || '')
    .trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  return {
    url, headers,
    async rpc(fn: string, args: Record<string, unknown>) {
      const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) });
      return r.ok ? r.json() : null;
    },
    async patch(table: string, match: string, body: Record<string, unknown>) {
      return fetch(`${url}/rest/v1/${table}?${match}`, {
        method: 'PATCH', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(body),
      });
    },
    async insert(table: string, body: Record<string, unknown>, prefer = 'return=minimal') {
      return fetch(`${url}/rest/v1/${table}`, {
        method: 'POST', headers: { ...headers, Prefer: prefer }, body: JSON.stringify(body),
      });
    },
    async select(table: string, query: string) {
      const r = await fetch(`${url}/rest/v1/${table}?${query}`, { headers });
      return r.ok ? r.json() : [];
    },
  };
}

/** Valida que el llamante sea superadmin (por su token). Devuelve el email o null. */
export async function requireSuperadmin(env: Env, request: Request): Promise<{ ok: boolean; email?: string; uid?: string; status?: number; error?: string }> {
  const base = (env.VITE_SUPABASE_URL || env.SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  const service = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const token = (request.headers.get('authorization') || '').replace('Bearer ', '').trim();
  if (!token) return { ok: false, status: 401, error: 'Falta el token de sesión.' };
  const meRes = await fetch(`${base}/auth/v1/user`, { headers: { apikey: service, Authorization: `Bearer ${token}` } });
  if (!meRes.ok) return { ok: false, status: 401, error: 'Sesión inválida.' };
  const me = await meRes.json();
  const email = me?.email; const uid = me?.id;
  if (!email) return { ok: false, status: 401, error: 'No se pudo identificar al usuario.' };
  const superRes = await fetch(
    `${base}/rest/v1/superadmins?select=email&email=eq.${encodeURIComponent(email)}`,
    { headers: { apikey: service, Authorization: `Bearer ${service}` } },
  );
  const rows = superRes.ok ? await superRes.json() : [];
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, status: 403, error: 'Solo el superadmin puede hacer esto.' };
  return { ok: true, email, uid };
}
