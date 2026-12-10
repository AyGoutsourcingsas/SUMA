// ============================================================
// SUMA ERP — Crear solicitud de contratación (Cloudflare Pages Function)
// Ruta: POST /api/create-application
// ============================================================
import { json, sb, type Env } from './_wompi';

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  const db = sb(env);
  try {
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const id = `SUMA-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const res = await db.insert('applications',
      { id, ...body, status: 'enviada', submitted_at: new Date().toISOString() },
      'return=representation');
    if (!res.ok) { const e = await res.text(); return json(500, { error: e }); }
    const data = await res.json().catch(() => null);
    return json(200, { application: Array.isArray(data) ? data[0] : data });
  } catch (err: any) {
    return json(500, { error: err?.message || 'Error interno.' });
  }
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
