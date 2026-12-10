// ============================================================
// SUMA ERP — Guardar método de pago + autorizar autopago (Cloudflare)
// Ruta: POST /api/save-payment-method
// ============================================================
import { json, getAcceptanceToken, tokenizeCard, createPaymentSource, wompiConfigured, sb, type Env } from './_wompi';

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  if (!wompiConfigured(env)) return json(500, { error: 'Faltan WOMPI_PUBLIC_KEY / WOMPI_PRIVATE_KEY en Cloudflare.' });
  const BASE = (env.VITE_SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  const SERVICE = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!BASE || !SERVICE) return json(500, { error: 'Faltan variables de Supabase en Cloudflare.' });

  try {
    // Valida sesión (cualquier usuario autenticado; el admin de su empresa).
    const token = (request.headers.get('authorization') || '').replace('Bearer ', '').trim();
    if (!token) return json(401, { error: 'Falta el token de sesión.' });
    const meRes = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: SERVICE, Authorization: `Bearer ${token}` } });
    if (!meRes.ok) return json(401, { error: 'Sesión inválida.' });
    const me = await meRes.json();
    const uid = me?.id;

    const body = await request.json().catch(() => ({})) as any;
    const { companyId, email, autopay, card } = body;
    if (!companyId || !email || !card?.number) return json(400, { error: 'companyId, email y datos de tarjeta son obligatorios.' });

    const acceptance = await getAcceptanceToken(env);
    const tok = await tokenizeCard(env, {
      number: String(card.number).replace(/\s+/g, ''),
      cvc: String(card.cvc), exp_month: String(card.exp_month), exp_year: String(card.exp_year),
      card_holder: String(card.card_holder || 'SUMA'),
    });
    const sourceId = await createPaymentSource(env, { cardToken: tok.token, customerEmail: email, acceptanceToken: acceptance });

    const db = sb(env);
    await db.patch('subscriptions', `company_id=eq.${encodeURIComponent(companyId)}`, {
      wompi_payment_source_id: sourceId, wompi_card_brand: tok.brand, wompi_card_last_four: tok.last_four,
      autopay_enabled: Boolean(autopay),
      autopay_authorized_at: autopay ? new Date().toISOString() : null,
      autopay_authorized_by: autopay ? uid : null,
    });

    return json(200, { success: true, brand: tok.brand, last_four: tok.last_four, autopay: Boolean(autopay) });
  } catch (err: any) {
    return json(400, { error: err?.message || 'No se pudo guardar el método de pago.' });
  }
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
