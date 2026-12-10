// ============================================================
// SUMA ERP — Guardar método de pago y AUTORIZAR autopago (Wompi)
// ------------------------------------------------------------
// El admin de la empresa (o el superadmin) registra una tarjeta: se
// tokeniza en Wompi, se crea una fuente de pago reutilizable y se guarda
// SOLO el token (payment_source_id) + marca/últimos 4. Si el cliente
// autoriza el autopago, se marca autopay_enabled con fecha/usuario.
//
// La tarjeta en claro solo viaja a esta función (servidor) y de ahí a
// Wompi; nunca se guarda en nuestra base.
// ============================================================
import { Handler } from '@netlify/functions';
import { getAcceptanceToken, tokenizeCard, createPaymentSource, wompiConfigured, sb } from './_wompi';

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Use POST.' });
  if (!wompiConfigured()) return json(500, { error: 'Faltan WOMPI_PUBLIC_KEY / WOMPI_PRIVATE_KEY en Netlify.' });

  const BASE = (process.env.VITE_SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  const SERVICE = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!BASE || !SERVICE) return json(500, { error: 'Faltan variables de Supabase en Netlify.' });

  try {
    // Validar sesión (admin de la empresa o superadmin). Verificamos el token.
    const token = (event.headers.authorization || '').replace('Bearer ', '').trim();
    if (!token) return json(401, { error: 'Falta el token de sesión.' });
    const meRes = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: SERVICE, Authorization: `Bearer ${token}` } });
    if (!meRes.ok) return json(401, { error: 'Sesión inválida.' });
    const me = await meRes.json();
    const uid = me?.id;

    const body = JSON.parse(event.body ?? '{}');
    const { companyId, email, autopay, card } = body as any;
    if (!companyId || !email || !card?.number) return json(400, { error: 'companyId, email y datos de tarjeta son obligatorios.' });

    // 1) acceptance token, 2) tokenizar, 3) crear fuente de pago
    const acceptance = await getAcceptanceToken();
    const tok = await tokenizeCard({
      number: String(card.number).replace(/\s+/g, ''),
      cvc: String(card.cvc), exp_month: String(card.exp_month), exp_year: String(card.exp_year),
      card_holder: String(card.card_holder || 'SUMA'),
    });
    const sourceId = await createPaymentSource({ cardToken: tok.token, customerEmail: email, acceptanceToken: acceptance });

    // 4) guardar en la suscripción (solo el token + metadatos no sensibles)
    const db = sb();
    await db.patch('subscriptions', `company_id=eq.${encodeURIComponent(companyId)}`, {
      wompi_payment_source_id: sourceId,
      wompi_card_brand: tok.brand,
      wompi_card_last_four: tok.last_four,
      autopay_enabled: Boolean(autopay),
      autopay_authorized_at: autopay ? new Date().toISOString() : null,
      autopay_authorized_by: autopay ? uid : null,
    });

    return json(200, { success: true, brand: tok.brand, last_four: tok.last_four, autopay: Boolean(autopay) });
  } catch (err: any) {
    return json(400, { error: err?.message || 'No se pudo guardar el método de pago.' });
  }
};

function json(statusCode: number, obj: unknown) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) };
}
