// ============================================================
// SUMA ERP — Crear ACCESO (login) a un empleado (Cloudflare Pages Function)
// Ruta: POST /api/create-employee-access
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
    const { employeeId, email, password, name, companyId, role } = body;
    if (!employeeId || !email || !password || !companyId) return json(400, { error: 'employeeId, email, password y companyId son obligatorios.' });
    const finalRole = ['admin', 'editor', 'user', 'viewer'].includes(role) ? role : 'editor';
    const displayName = name || email.split('@')[0];

    const limitRes = await fetch(`${BASE}/rest/v1/rpc/company_can_add_user`,
      { method: 'POST', headers: authHeaders, body: JSON.stringify({ p_company: companyId }) });
    if (limitRes.ok) {
      const lim = await limitRes.json().catch(() => null);
      if (lim && lim.can_add === false) return json(409, { error: `La empresa alcanzó su tope de usuarios (${lim.count}/${lim.limit}).` });
    }

    const createRes = await fetch(`${BASE}/auth/v1/admin/users`, {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { name: displayName } }),
    });
    const createData = await createRes.json();
    if (!createRes.ok) return json(400, { error: createData?.msg || createData?.error_description || createData?.error || 'No se pudo crear el acceso.' });
    const userId = createData?.id || createData?.user?.id;
    if (!userId) return json(500, { error: 'El acceso se creó pero no se obtuvo su id.' });

    const linkRes = await fetch(`${BASE}/rest/v1/company_users?on_conflict=auth_id`, {
      method: 'POST', headers: { ...authHeaders, Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ auth_id: userId, email, name: displayName, company_id: companyId, role: finalRole, status: 'Activo' }),
    });
    if (!linkRes.ok) { const e = await linkRes.text(); return json(500, { error: 'Acceso creado, pero no se pudo asociar a la empresa: ' + e }); }

    const empRes = await fetch(`${BASE}/rest/v1/employees?id=eq.${encodeURIComponent(employeeId)}`, {
      method: 'PATCH', headers: { ...authHeaders, Prefer: 'return=minimal' }, body: JSON.stringify({ auth_id: userId }),
    });
    if (!empRes.ok) { const e = await empRes.text(); return json(500, { error: 'Acceso creado y asociado, pero no se pudo vincular a la ficha del empleado: ' + e }); }

    return json(200, { success: true, user_id: userId });
  } catch (err: any) {
    return json(500, { error: err?.message || 'Error interno.' });
  }
};

export const onRequest = async (context: { request: Request; env: Env }) => {
  if (context.request.method !== 'POST') return json(405, { error: 'Use POST.' });
  return onRequestPost(context);
};
