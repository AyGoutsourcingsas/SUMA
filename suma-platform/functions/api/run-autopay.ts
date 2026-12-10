// ============================================================
// SUMA ERP — Autopago (Cloudflare Pages Function, invocable por cron)
// Ruta: POST /api/run-autopay
// ------------------------------------------------------------
// Cloudflare Pages no agenda crons como Netlify. Para automatizarlo:
//   - Crea un Cron Trigger en un Worker que haga POST a esta ruta con
//     header  Authorization: Bearer <CRON_SECRET>, o
//   - usa un cron externo (cron-job.org) apuntando aquí con ese header.
// Protegido con CRON_SECRET (si está definido).
// ============================================================
import { json, chargePaymentSource, wompiConfigured, sb, type Env } from './_wompi';

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  const cronSecret = (env.CRON_SECRET || '').trim();
  if (cronSecret) {
    const auth = (request.headers.get('authorization') || '').replace('Bearer ', '').trim();
    if (auth !== cronSecret) return json(401, { error: 'No autorizado.' });
  }
  if (!wompiConfigured(env)) return json(200, { skipped: 'Wompi no configurado.' });

  const db = sb(env);
  const today = new Date().toISOString().slice(0, 10);
  const due = await db.rpc('billings_due_for_autopay', { p_date: today });
  if (!Array.isArray(due) || due.length === 0) return json(200, { processed: 0 });

  let approved = 0, declined = 0, errors = 0;
  for (const row of due) {
    const reference = `autopay_${row.billing_id}_${today}`;
    let result = 'pendiente'; let txId: string | null = null; let detail = '';
    try {
      const tx = await chargePaymentSource(env, { paymentSourceId: row.payment_source_id, amountCOP: Number(row.total), customerEmail: 'cobros@suma.co', reference });
      txId = tx.id;
      result = tx.status === 'APPROVED' ? 'aprobado' : tx.status === 'DECLINED' ? 'rechazado' : 'pendiente';
    } catch (e: any) { result = 'error'; detail = e?.message || 'Error.'; }

    await db.insert('payment_attempts', { company_id: row.company_id, billing_id: row.billing_id, kind: 'autopago', amount: row.total, wompi_transaction_id: txId, result, detail });
    await db.patch('billings', `id=eq.${row.billing_id}`, { attempts: (row.attempts ?? 0) + 1, wompi_transaction_id: txId });
    if (result === 'aprobado') { approved++; await db.patch('billings', `id=eq.${row.billing_id}`, { status: 'pagado', paid_at: new Date().toISOString() }); }
    else if (result === 'rechazado') declined++;
    else errors++;
  }
  return json(200, { processed: due.length, approved, declined, errors });
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
