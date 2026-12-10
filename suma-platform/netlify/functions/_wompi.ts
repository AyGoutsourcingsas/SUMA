// ============================================================
// SUMA ERP — Helper Wompi (compartido por las functions de pago)
// ------------------------------------------------------------
// Flujo de cobro recurrente de Wompi (Colombia):
//   1. acceptance token  -> GET  /merchants/{public_key}
//   2. tokenizar tarjeta -> POST /tokens/cards            (public key)
//   3. crear fuente pago -> POST /payment_sources          (private key)
//   4. cobrar            -> POST /transactions             (private key)
//
// Variables de entorno (Netlify):
//   WOMPI_PUBLIC_KEY        (pub_...)  — tokenización
//   WOMPI_PRIVATE_KEY       (prv_...)  — fuentes de pago y transacciones
//   WOMPI_BASE_URL          (opcional; por defecto producción)
// ============================================================

const BASE = (process.env.WOMPI_BASE_URL || 'https://production.wompi.co/v1').replace(/\/$/, '');
const PUBLIC = (process.env.WOMPI_PUBLIC_KEY || '').trim();
const PRIVATE = (process.env.WOMPI_PRIVATE_KEY || '').trim();

export function wompiConfigured(): boolean {
  return Boolean(PUBLIC && PRIVATE);
}

/** Token de aceptación (obligatorio para tokenizar/crear fuentes). */
export async function getAcceptanceToken(): Promise<string> {
  const res = await fetch(`${BASE}/merchants/${PUBLIC}`);
  if (!res.ok) throw new Error('No se pudo obtener el token de aceptación de Wompi.');
  const data = await res.json();
  const token = data?.data?.presigned_acceptance?.acceptance_token;
  if (!token) throw new Error('Respuesta de Wompi sin acceptance_token.');
  return token;
}

/** Tokeniza una tarjeta (datos sensibles solo viajan aquí, al servidor). */
export async function tokenizeCard(card: {
  number: string; cvc: string; exp_month: string; exp_year: string; card_holder: string;
}): Promise<{ token: string; brand: string; last_four: string }> {
  const res = await fetch(`${BASE}/tokens/cards`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${PUBLIC}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(card),
  });
  const data = await res.json();
  if (!res.ok || data?.status === 'ERROR') {
    throw new Error(data?.error?.messages ? JSON.stringify(data.error.messages) : 'Tarjeta rechazada por Wompi.');
  }
  return {
    token: data?.data?.id,
    brand: data?.data?.brand ?? '',
    last_four: data?.data?.last_four ?? '',
  };
}

/** Crea una fuente de pago reutilizable (token para autopago). */
export async function createPaymentSource(args: {
  cardToken: string; customerEmail: string; acceptanceToken: string;
}): Promise<string> {
  const res = await fetch(`${BASE}/payment_sources`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${PRIVATE}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'CARD',
      token: args.cardToken,
      customer_email: args.customerEmail,
      acceptance_token: args.acceptanceToken,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data?.data?.id) {
    throw new Error(data?.error?.reason || 'No se pudo crear la fuente de pago en Wompi.');
  }
  return String(data.data.id);
}

/** Cobra un monto (en pesos) a una fuente de pago. Devuelve la transacción. */
export async function chargePaymentSource(args: {
  paymentSourceId: string; amountCOP: number; customerEmail: string; reference: string;
}): Promise<{ id: string; status: string }> {
  const acceptance = await getAcceptanceToken();
  const res = await fetch(`${BASE}/transactions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${PRIVATE}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount_in_cents: Math.round(args.amountCOP * 100),
      currency: 'COP',
      customer_email: args.customerEmail,
      payment_source_id: Number(args.paymentSourceId),
      reference: args.reference,
      acceptance_token: acceptance,
      payment_method: { type: 'CARD', installments: 1 },
    }),
  });
  const data = await res.json();
  if (!res.ok || !data?.data?.id) {
    throw new Error(data?.error?.reason || 'Wompi rechazó la transacción.');
  }
  return { id: String(data.data.id), status: String(data.data.status) };
}

// Cliente REST mínimo de Supabase con service_role (sin SDK, evita 502).
export function sb() {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '')
    .trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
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
    async insert(table: string, body: Record<string, unknown>) {
      return fetch(`${url}/rest/v1/${table}`, {
        method: 'POST', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(body),
      });
    },
    async select(table: string, query: string) {
      const r = await fetch(`${url}/rest/v1/${table}?${query}`, { headers });
      return r.ok ? r.json() : [];
    },
  };
}

export function verifyCaller() { /* placeholder: cada función valida su propio token */ }
