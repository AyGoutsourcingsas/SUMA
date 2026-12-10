// ============================================================
// SUMA ERP — Restablecer contraseña de un usuario (Cloudflare Pages Function)
// Ruta: POST /api/reset-user-password
// ============================================================
import { json, requireSuperadmin, type Env } from './_wompi';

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
    const { authId, password } = body;
    if (!authId || !password) return json(400, { error: 'authId y password son obligatorios.' });
    if (password.length < 8) return json(400, { error: 'La contraseña debe tener al menos 8 caracteres.' });

    const upRes = await fetch(`${BASE}/auth/v1/admin/users/${encodeURIComponent(authId)}`, {
      method: 'PUT', headers: authHeaders, body: JSON.stringify({ password }),
    });
    const upData = await upRes.json().catch(() => ({}));
    if (!upRes.ok) return json(400, { error: upData?.msg || upData?.error_description || upData?.error || 'No se pudo restablecer la contraseña.' });
    return json(200, { success: true });
  } catch (err: any) {
    return json(500, { error: err?.message || 'Error interno.' });
  }
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
