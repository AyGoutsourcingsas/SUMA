// ============================================================
// SUMA ERP — Recordatorios de pago (Resend) — Scheduled Function
// ------------------------------------------------------------
// Cada día de la ventana de pago, envía un recordatorio al admin de cada
// empresa con un cobro pendiente (hasta que pague o se cierre la ventana).
// Registra el envío en billing_reminders para no duplicar en el día.
//
// ACTIVAR EL CRON (cuando conectes Resend):
//   [functions."send-billing-reminders"]
//     schedule = "0 14 * * *"   # 9:00 a.m. Colombia
// o descomenta `export const config` abajo.
// Requiere RESEND_API_KEY en Netlify.
// ============================================================
import { Handler } from '@netlify/functions';
import { sb } from './_wompi';

// export const config = { schedule: '0 14 * * *' };  // <- descomenta para activar

export const handler: Handler = async (event) => {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const isScheduled = Boolean((event as any).headers?.['x-nf-event'] || !event.httpMethod);
  if (!isScheduled && cronSecret) {
    const auth = (event.headers?.authorization || '').replace('Bearer ', '').trim();
    if (auth !== cronSecret) return json(401, { error: 'No autorizado.' });
  }
  const RESEND = (process.env.RESEND_API_KEY || '').trim();
  const FROM = process.env.RESEND_FROM_EMAIL || 'SUMA <onboarding@resend.dev>';
  if (!RESEND) return json(200, { skipped: 'RESEND_API_KEY no configurada.' });

  const db = sb();
  const today = new Date().toISOString().slice(0, 10);
  const pending = await db.rpc('billings_need_reminder', { p_date: today });
  if (!Array.isArray(pending) || pending.length === 0) return json(200, { reminded: 0 });

  let sent = 0;
  for (const row of pending) {
    // Buscar un correo de admin de la empresa.
    const admins = await db.select('company_users', `company_id=eq.${row.company_id}&role=in.(admin,owner)&select=email&limit=1`);
    const to = Array.isArray(admins) && admins[0]?.email;
    if (!to) continue;

    const html = `
      <div style="font-family:system-ui,Arial,sans-serif;color:#111">
        <h2>Recordatorio de pago — SUMA</h2>
        <p>Tu mensualidad por <strong>$${Number(row.total).toLocaleString('es-CO')}</strong> está pendiente.</p>
        <p>Fecha límite de pago: <strong>${row.pay_to}</strong>.</p>
        <p>Ingresa a SUMA para pagar con tarjeta, o se intentará el débito automático si lo autorizaste.</p>
      </div>`;
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to, subject: 'Recordatorio de pago — SUMA', html }),
    });
    if (r.ok) {
      await db.insert('billing_reminders', { billing_id: row.billing_id, company_id: row.company_id, sent_on: today });
      sent++;
    }
  }

  return json(200, { reminded: sent, candidates: pending.length });
};

function json(statusCode: number, obj: unknown) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) };
}
