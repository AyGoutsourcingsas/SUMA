// ============================================================
// SUMA ERP — Eliminar un usuario (Cloudflare Pages Function)
// Ruta: POST /api/delete-user
// Borra el usuario de Supabase Auth (service_role) y limpia company_users
// vía la RPC admin_unlink_user. Solo superadmin.
// ============================================================
import { json, requireSuperadmin, sb, type Env } from './_wompi';

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  const BASE = (env.VITE_SUPABASE_URL || env.SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  const SERVICE = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!BASE || !SERVICE) return json(500, { error: 'Faltan variables en Cloudflare.' });
  const authHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };

  try {
    const auth = await requireSuperadmin(env, request);
    if (!auth.ok) return json(auth.status ?? 403, { error: auth.error });

    const body = await request.json().catch(() => ({})) as Record<string, string>;
    const { authId } = body;
    if (!authId) return json(400, { error: 'authId es obligatorio.' });

    // 1) Limpiar company_users / desvincular empleado (RPC).
    const db = sb(env);
    await db.rpc('admin_unlink_user', { p_auth_id: authId });

    // 2) Borrar el usuario de Auth.
    const delRes = await fetch(`${BASE}/auth/v1/admin/users/${encodeURIComponent(authId)}`, {
      method: 'DELETE', headers: authHeaders,
    });
    if (!delRes.ok && delRes.status !== 404) {
      const e = await delRes.text();
      return json(500, { error: 'Se desvinculó de la empresa, pero no se pudo borrar la cuenta: ' + e });
    }
    return json(200, { success: true });
  } catch (err: any) {
    return json(500, { error: err?.message || 'Error interno.' });
  }
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
