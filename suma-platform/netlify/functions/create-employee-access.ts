// ============================================================
// SUMA ERP — Función Serverless: Crear ACCESO (login) a un empleado
// ------------------------------------------------------------
// Dado un empleado de RRHH, le crea una cuenta de login (Supabase Auth),
// lo asocia a la empresa en company_users y vincula employees.auth_id a esa
// cuenta. Así el empleado entra, ve SUS tareas y ficha en Productividad.
//
// Usa service_role (solo servidor). Valida que QUIEN llama sea superadmin.
// Respeta el tope de usuarios del plan (company_can_add_user).
//
// Variables de entorno en Netlify:
//   VITE_SUPABASE_URL            (sin /rest/v1/)
//   SUPABASE_SERVICE_ROLE_KEY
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
    // 1) Validar superadmin.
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
      return json(403, { error: 'Solo el superadmin puede crear accesos de empleados.' });
    }

    // 2) Datos.
    const body = JSON.parse(event.body ?? '{}');
    const { employeeId, email, password, name, companyId, role } = body as Record<string, string>;
    if (!employeeId || !email || !password || !companyId) {
      return json(400, { error: 'employeeId, email, password y companyId son obligatorios.' });
    }
    const finalRole = ['admin', 'editor', 'user', 'viewer'].includes(role) ? role : 'editor';
    const displayName = name || email.split('@')[0];

    // 2b) Tope de usuarios por plan.
    const limitRes = await fetch(`${BASE}/rest/v1/rpc/company_can_add_user`,
      { method: 'POST', headers: authHeaders, body: JSON.stringify({ p_company: companyId }) });
    if (limitRes.ok) {
      const lim = await limitRes.json().catch(() => null);
      if (lim && lim.can_add === false) {
        return json(409, { error: `La empresa alcanzó su tope de usuarios (${lim.count}/${lim.limit}). Sube el plan o el tope antes de crear más accesos.` });
      }
    }

    // 3) Crear usuario Auth.
    const createRes = await fetch(`${BASE}/auth/v1/admin/users`, {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { name: displayName } }),
    });
    const createData = await createRes.json();
    if (!createRes.ok) {
      return json(400, { error: createData?.msg || createData?.error_description || createData?.error || 'No se pudo crear el acceso.' });
    }
    const userId = createData?.id || createData?.user?.id;
    if (!userId) return json(500, { error: 'El acceso se creó pero no se obtuvo su id.' });

    // 4) company_users (upsert por auth_id).
    const linkRes = await fetch(`${BASE}/rest/v1/company_users?on_conflict=auth_id`, {
      method: 'POST', headers: { ...authHeaders, Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ auth_id: userId, email, name: displayName, company_id: companyId, role: finalRole, status: 'Activo' }),
    });
    if (!linkRes.ok) {
      const linkErr = await linkRes.text();
      return json(500, { error: 'Acceso creado, pero no se pudo asociar a la empresa: ' + linkErr });
    }

    // 5) Vincular la ficha del empleado con su login (employees.auth_id).
    const empRes = await fetch(`${BASE}/rest/v1/employees?id=eq.${encodeURIComponent(employeeId)}`, {
      method: 'PATCH', headers: { ...authHeaders, Prefer: 'return=minimal' },
      body: JSON.stringify({ auth_id: userId }),
    });
    if (!empRes.ok) {
      const empErr = await empRes.text();
      return json(500, { error: 'Acceso creado y asociado, pero no se pudo vincular a la ficha del empleado: ' + empErr });
    }

    return json(200, { success: true, user_id: userId });
  } catch (err: any) {
    return json(500, { error: err?.message || 'Error interno.' });
  }
};

function json(statusCode: number, obj: unknown) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) };
}
