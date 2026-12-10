// ============================================================
// SUMA ERP — Función Serverless: Restablecer contraseña de un usuario
// ------------------------------------------------------------
// El superadmin fija una contraseña temporal para un usuario de empresa
// (p. ej. cuando el usuario la olvidó o fue bloqueado). Usa service_role,
// que vive SOLO en el servidor. Valida que QUIEN llama sea superadmin.
//
// Variables de entorno en Netlify:
//   VITE_SUPABASE_URL            (URL del proyecto, sin /rest/v1/)
//   SUPABASE_SERVICE_ROLE_KEY    (service_role)
// ============================================================
import { Handler } from '@netlify/functions';

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Use POST.' });

  const BASE = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '')
    .trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  const SERVICE = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || '').trim();
  if (!BASE || !SERVICE) {
    return json(500, { error: 'Faltan variables en Netlify.', tiene_url: Boolean(BASE), tiene_service_key: Boolean(SERVICE) });
  }
  const authHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };

  try {
    // 1) Validar que quien llama es superadmin.
    const token = (event.headers.authorization || event.headers.Authorization || '').replace('Bearer ', '').trim();
    if (!token) return json(401, { error: 'Falta el token de sesión.' });
    const meRes = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: SERVICE, Authorization: `Bearer ${token}` } });
    if (!meRes.ok) return json(401, { error: 'Sesión inválida.' });
    const me = await meRes.json();
    const callerEmail = me?.email;
    if (!callerEmail) return json(401, { error: 'No se pudo identificar al usuario.' });
    const superRes = await fetch(
      `${BASE}/rest/v1/superadmins?select=email&email=eq.${encodeURIComponent(callerEmail)}`,
      { headers: authHeaders },
    );
    const superRows = superRes.ok ? await superRes.json() : [];
    if (!Array.isArray(superRows) || superRows.length === 0) {
      return json(403, { error: 'Solo el superadmin puede restablecer contraseñas.' });
    }

    // 2) Datos.
    const body = JSON.parse(event.body ?? '{}');
    const { authId, password } = body as Record<string, string>;
    if (!authId || !password) return json(400, { error: 'authId y password son obligatorios.' });
    if (password.length < 8) return json(400, { error: 'La contraseña debe tener al menos 8 caracteres.' });

    // 3) Actualizar la contraseña del usuario (Auth Admin API).
    const upRes = await fetch(`${BASE}/auth/v1/admin/users/${encodeURIComponent(authId)}`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ password }),
    });
    const upData = await upRes.json().catch(() => ({}));
    if (!upRes.ok) {
      return json(400, { error: upData?.msg || upData?.error_description || upData?.error || 'No se pudo restablecer la contraseña.' });
    }
    return json(200, { success: true });
  } catch (err: any) {
    return json(500, { error: err?.message || 'Error interno.' });
  }
};

function json(statusCode: number, obj: unknown) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) };
}
