// ============================================================
// SUMA ERP — Recordatorios de pago (Cloudflare Pages Function, invocable por cron)
// Ruta: POST /api/send-billing-reminders
// Protegido con CRON_SECRET. Requiere RESEND_API_KEY.
// ============================================================
import { json, sb, type Env } from './_wompi';

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  const cronSecret = (env.CRON_SECRET || '').trim();
  if (cronSecret) {
    const auth = (request.headers.get('authorization') || '').replace('Bearer ', '').trim();
    if (auth !== cronSecret) return json(401, { error: 'No autorizado.' });
  }
  const RESEND = (env.RESEND_API_KEY || '').trim();
  const FROM = env.RESEND_FROM_EMAIL || 'SUMA <onboarding@resend.dev>';
  if (!RESEND) return json(200, { skipped: 'RESEND_API_KEY no configurada.' });

  const db = sb(env);
  const today = new Date().toISOString().slice(0, 10);
  const pending = await db.rpc('billings_need_reminder', { p_date: today });
  if (!Array.isArray(pending) || pending.length === 0) return json(200, { reminded: 0 });

  let sent = 0;
  for (const row of pending) {
    const admins = await db.select('company_users', `company_id=eq.${row.company_id}&role=in.(admin,owner)&select=email&limit=1`);
    const to = Array.isArray(admins) && admins[0]?.email;
    if (!to) continue;
    const html = `<div style="font-family:system-ui,Arial,sans-serif;color:#111">
      <h2>Recordatorio de pago — SUMA</h2>
      <p>Tu mensualidad por <strong>$${Number(row.total).toLocaleString('es-CO')}</strong> está pendiente.</p>
      <p>Fecha límite de pago: <strong>${row.pay_to}</strong>.</p>
      <p>Ingresa a SUMA para pagar con tarjeta, o se intentará el débito automático si lo autorizaste.</p></div>`;
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to, subject: 'Recordatorio de pago — SUMA', html }),
    });
    if (r.ok) { await db.insert('billing_reminders', { billing_id: row.billing_id, company_id: row.company_id, sent_on: today }); sent++; }
  }
  return json(200, { reminded: sent, candidates: pending.length });
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
