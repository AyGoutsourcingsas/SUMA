// ============================================================
// SUMA ERP — Ciclo de facturación (Cloudflare Pages Function, para cron)
// Ruta: POST /api/run-billing-cycle
// Protegido con CRON_SECRET. Emite automáticamente los cobros en borrador cuya
// fecha de emisión ya pasó (auto_emit_due_billings, migración 041), para que
// ningún cobro se quede sin enviar si el superadmin no dio el clic manual.
// Programar 1 vez al día en cron-job.org con header Authorization: Bearer <CRON_SECRET>.
// ============================================================
import { json, sb, type Env } from './_wompi';

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  const cronSecret = (env.CRON_SECRET || '').trim();
  if (cronSecret) {
    const auth = (request.headers.get('authorization') || '').replace('Bearer ', '').trim();
    if (auth !== cronSecret) return json(401, { error: 'No autorizado.' });
  }
  const db = sb(env);
  try {
    const emitted = await db.rpc('auto_emit_due_billings', {});
    return json(200, { emitted: typeof emitted === 'number' ? emitted : emitted });
  } catch (e: any) {
    return json(500, { error: e?.message || 'Error ejecutando el ciclo de facturación.' });
  }
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
