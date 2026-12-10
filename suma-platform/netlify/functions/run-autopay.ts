// ============================================================
// SUMA ERP — Autopago programado (Wompi) — Netlify Scheduled Function
// ------------------------------------------------------------
// Recorre los cobros cuya ventana de pago incluye HOY, de empresas con
// autopago autorizado y tarjeta tokenizada, e intenta el débito con Wompi.
// Audita cada intento y marca pagados los aprobados (el webhook reconfirma).
//
// ACTIVAR EL CRON (cuando tengas Wompi en producción):
//   1. Descomenta el bloque `export const config` de abajo, o
//   2. Añade en netlify.toml:
//        [functions."run-autopay"]
//          schedule = "0 13 * * *"   # 8:00 a.m. Colombia (UTC-5), todos los días
//
// Mientras tanto, puedes invocarla manualmente (GET/POST) con un header
// Authorization: Bearer <CRON_SECRET> para probar.
// ============================================================
import { Handler } from '@netlify/functions';
import { chargePaymentSource, wompiConfigured, sb } from './_wompi';

// export const config = { schedule: '0 13 * * *' };  // <- descomenta para activar el cron

export const handler: Handler = async (event) => {
  // Seguridad: si se invoca por HTTP (no por el scheduler), exigir CRON_SECRET.
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const isScheduled = Boolean((event as any).headers?.['x-nf-event'] || !event.httpMethod);
  if (!isScheduled && cronSecret) {
    const auth = (event.headers?.authorization || '').replace('Bearer ', '').trim();
    if (auth !== cronSecret) return json(401, { error: 'No autorizado.' });
  }
  if (!wompiConfigured()) return json(200, { skipped: 'Wompi no configurado.' });

  const db = sb();
  const today = new Date().toISOString().slice(0, 10);
  const due = await db.rpc('billings_due_for_autopay', { p_date: today });
  if (!Array.isArray(due) || due.length === 0) return json(200, { processed: 0 });

  let approved = 0, declined = 0, errors = 0;
  for (const row of due) {
    const reference = `autopay_${row.billing_id}_${today}`;
    let result = 'pendiente'; let txId: string | null = null; let detail = '';
    try {
      const tx = await chargePaymentSource({
        paymentSourceId: row.payment_source_id, amountCOP: Number(row.total),
        customerEmail: 'cobros@suma.co', reference,
      });
      txId = tx.id;
      result = tx.status === 'APPROVED' ? 'aprobado' : tx.status === 'DECLINED' ? 'rechazado' : 'pendiente';
    } catch (e: any) { result = 'error'; detail = e?.message || 'Error.'; }

    await db.insert('payment_attempts', {
      company_id: row.company_id, billing_id: row.billing_id, kind: 'autopago',
      amount: row.total, wompi_transaction_id: txId, result, detail,
    });
    await db.patch('billings', `id=eq.${row.billing_id}`, { attempts: (row.attempts ?? 0) + 1, wompi_transaction_id: txId });

    if (result === 'aprobado') { approved++; await db.patch('billings', `id=eq.${row.billing_id}`, { status: 'pagado', paid_at: new Date().toISOString() }); }
    else if (result === 'rechazado') declined++;
    else errors++;
  }

  return json(200, { processed: due.length, approved, declined, errors });
};

function json(statusCode: number, obj: unknown) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) };
}
