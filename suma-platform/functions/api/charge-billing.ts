// ============================================================
// SUMA ERP — Cobrar un billing con la tarjeta guardada (Cloudflare)
// Ruta: POST /api/charge-billing
// ============================================================
import { json, chargePaymentSource, wompiConfigured, sb, type Env } from './_wompi';

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  if (!wompiConfigured(env)) return json(500, { error: 'Faltan WOMPI_PUBLIC_KEY / WOMPI_PRIVATE_KEY en Cloudflare.' });
  const BASE = (env.VITE_SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  const SERVICE = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!BASE || !SERVICE) return json(500, { error: 'Faltan variables de Supabase en Cloudflare.' });

  try {
    const token = (request.headers.get('authorization') || '').replace('Bearer ', '').trim();
    if (!token) return json(401, { error: 'Falta el token de sesión.' });
    const meRes = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: SERVICE, Authorization: `Bearer ${token}` } });
    if (!meRes.ok) return json(401, { error: 'Sesión inválida.' });

    const body = await request.json().catch(() => ({})) as any;
    const { billingId, email } = body;
    if (!billingId) return json(400, { error: 'billingId es obligatorio.' });

    const db = sb(env);
    const rows = await db.select('billings', `id=eq.${encodeURIComponent(billingId)}&select=id,company_id,total,status,period,attempts`);
    const b = Array.isArray(rows) ? rows[0] : null;
    if (!b) return json(404, { error: 'Cobro no encontrado.' });
    if (b.status === 'pagado') return json(409, { error: 'Este cobro ya está pagado.' });

    const subs = await db.select('subscriptions', `company_id=eq.${b.company_id}&select=wompi_payment_source_id`);
    const sourceId = Array.isArray(subs) && subs[0]?.wompi_payment_source_id;
    if (!sourceId) return json(400, { error: 'La empresa no tiene un método de pago guardado. Registra una tarjeta primero.' });

    const reference = `billing_${b.id}`;
    let result = 'pendiente'; let txId: string | null = null; let detail = '';
    try {
      const tx = await chargePaymentSource(env, { paymentSourceId: sourceId, amountCOP: Number(b.total), customerEmail: email || 'cobros@suma.co', reference });
      txId = tx.id;
      result = tx.status === 'APPROVED' ? 'aprobado' : tx.status === 'DECLINED' ? 'rechazado' : 'pendiente';
    } catch (e: any) { result = 'error'; detail = e?.message || 'Error al cobrar.'; }

    await db.insert('payment_attempts', { company_id: b.company_id, billing_id: b.id, kind: 'manual', amount: b.total, wompi_transaction_id: txId, result, detail });
    await db.patch('billings', `id=eq.${b.id}`, { attempts: (b.attempts ?? 0) + 1, wompi_transaction_id: txId });
    if (result === 'aprobado') await db.patch('billings', `id=eq.${b.id}`, { status: 'pagado', paid_at: new Date().toISOString() });

    return json(200, { success: result === 'aprobado', result, transaction_id: txId, detail });
  } catch (err: any) {
    return json(500, { error: err?.message || 'Error interno.' });
  }
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
