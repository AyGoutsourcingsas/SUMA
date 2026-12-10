// ============================================================
// SUMA ERP — Cobrar un billing con la fuente de pago guardada (Wompi)
// ------------------------------------------------------------
// Cobra un cobro (billing) a la tarjeta tokenizada de la empresa.
// Lo usa:
//   - el ADMIN de la empresa: "Pagar ahora".
//   - el SUPERADMIN: forzar un cobro desde la consola.
//   - el cron de autopago (run-autopay) internamente.
// Registra un payment_attempt y, si Wompi aprueba de una vez, marca el
// billing pagado (el webhook también lo confirma de forma asíncrona).
// ============================================================
import { Handler } from '@netlify/functions';
import { chargePaymentSource, wompiConfigured, sb } from './_wompi';

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Use POST.' });
  if (!wompiConfigured()) return json(500, { error: 'Faltan WOMPI_PUBLIC_KEY / WOMPI_PRIVATE_KEY en Netlify.' });

  const BASE = (process.env.VITE_SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  const SERVICE = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!BASE || !SERVICE) return json(500, { error: 'Faltan variables de Supabase en Netlify.' });

  try {
    const token = (event.headers.authorization || '').replace('Bearer ', '').trim();
    if (!token) return json(401, { error: 'Falta el token de sesión.' });
    const meRes = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: SERVICE, Authorization: `Bearer ${token}` } });
    if (!meRes.ok) return json(401, { error: 'Sesión inválida.' });

    const body = JSON.parse(event.body ?? '{}');
    const { billingId, email } = body as any;
    if (!billingId) return json(400, { error: 'billingId es obligatorio.' });

    const db = sb();
    // Cargar el billing + la suscripción (token)
    const rows = await db.select('billings', `id=eq.${encodeURIComponent(billingId)}&select=id,company_id,total,status,period`);
    const b = Array.isArray(rows) ? rows[0] : null;
    if (!b) return json(404, { error: 'Cobro no encontrado.' });
    if (b.status === 'pagado') return json(409, { error: 'Este cobro ya está pagado.' });

    const subs = await db.select('subscriptions', `company_id=eq.${b.company_id}&select=wompi_payment_source_id`);
    const sourceId = Array.isArray(subs) && subs[0]?.wompi_payment_source_id;
    if (!sourceId) return json(400, { error: 'La empresa no tiene un método de pago guardado. Registra una tarjeta primero.' });

    const reference = `billing_${b.id}`;
    let result = 'pendiente'; let txId: string | null = null; let detail = '';
    try {
      const tx = await chargePaymentSource({ paymentSourceId: sourceId, amountCOP: Number(b.total), customerEmail: email || 'cobros@suma.co', reference });
      txId = tx.id;
      result = tx.status === 'APPROVED' ? 'aprobado' : tx.status === 'DECLINED' ? 'rechazado' : 'pendiente';
    } catch (e: any) {
      result = 'error'; detail = e?.message || 'Error al cobrar.';
    }

    // Auditar intento e incrementar contador
    await db.insert('payment_attempts', {
      company_id: b.company_id, billing_id: b.id, kind: 'manual',
      amount: b.total, wompi_transaction_id: txId, result, detail,
    });
    await db.patch('billings', `id=eq.${b.id}`, { attempts: (b.attempts ?? 0) + 1, wompi_transaction_id: txId });

    // Si Wompi aprobó de inmediato, marcar pagado (el webhook lo reconfirma).
    if (result === 'aprobado') {
      await db.patch('billings', `id=eq.${b.id}`, { status: 'pagado', paid_at: new Date().toISOString() });
    }

    return json(200, { success: result === 'aprobado', result, transaction_id: txId, detail });
  } catch (err: any) {
    return json(500, { error: err?.message || 'Error interno.' });
  }
};

function json(statusCode: number, obj: unknown) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) };
}
