// ============================================================
// SUMA ERP — Función Serverless: Crear usuario de una empresa
// ------------------------------------------------------------
// Crea un usuario de login (Supabase Auth) y lo asocia a una empresa
// con su rol en company_users. Usa la SERVICE_ROLE key, que vive SOLO
// aquí (servidor), nunca en el frontend.
//
// Seguridad: valida que QUIEN llama sea superadmin (verifica su token
// contra la tabla superadmins) antes de crear nada.
//
// Variables de entorno requeridas en Netlify:
//   VITE_SUPABASE_URL            (la URL del proyecto, sin /rest/v1/)
//   SUPABASE_SERVICE_ROLE_KEY    (Supabase > Settings > API > service_role)
// ============================================================
import { Handler } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Use POST.' }) };
  }

  // Leer variables DENTRO del handler (no a nivel de módulo): así toma los
  // valores del deploy actual y funciona aunque estén marcadas como "secret".
  // Aceptamos varios nombres por robustez.
  const SUPABASE_URL = (
    process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || ''
  ).trim().replace(/\/rest\/v1\/?$/, '');
  const SERVICE_KEY = (
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || ''
  ).trim();

  if (!SUPABASE_URL || !SERVICE_KEY) {
    return {
      statusCode: 500,
      body: JSON.stringify({
        error: 'Faltan variables en Netlify.',
        tiene_url: Boolean(SUPABASE_URL),
        tiene_service_key: Boolean(SERVICE_KEY),
        ayuda: 'Agrega VITE_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY y redesplega (Clear cache and deploy).',
      }),
    };
  }

  // Cliente admin (service_role): omite RLS. Solo en el servidor.
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  try {
    // 1) Validar que quien llama es superadmin (por su token Bearer).
    const token = (event.headers.authorization || event.headers.Authorization || '').replace('Bearer ', '').trim();
    if (!token) return { statusCode: 401, body: JSON.stringify({ error: 'Falta el token de sesión.' }) };

    const { data: caller, error: callerErr } = await admin.auth.getUser(token);
    if (callerErr || !caller?.user?.email) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Sesión inválida.' }) };
    }
    const { data: isSuper } = await admin
      .from('superadmins').select('email').eq('email', caller.user.email).maybeSingle();
    if (!isSuper) {
      return { statusCode: 403, body: JSON.stringify({ error: 'Solo el superadmin puede crear usuarios.' }) };
    }

    // 2) Datos del nuevo usuario.
    const body = JSON.parse(event.body ?? '{}');
    const { email, password, name, companyId, role } = body as {
      email?: string; password?: string; name?: string; companyId?: string; role?: string;
    };
    if (!email || !password || !companyId) {
      return { statusCode: 400, body: JSON.stringify({ error: 'email, password y companyId son obligatorios.' }) };
    }
    const validRoles = ['admin', 'editor', 'user', 'viewer'];
    const finalRole = validRoles.includes(role || '') ? role : 'editor';

    // 3) Crear el usuario en Auth (confirmado, sin correo de verificación).
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name: name || email.split('@')[0] },
    });
    if (createErr || !created?.user) {
      return { statusCode: 400, body: JSON.stringify({ error: createErr?.message || 'No se pudo crear el usuario.' }) };
    }

    // 4) Enlazarlo a la empresa con su rol en company_users.
    //    El trigger handle_new_auth_user ya creó una fila; la actualizamos
    //    con la empresa y el rol (o la insertamos si no existe).
    const { error: linkErr } = await admin.from('company_users').upsert({
      auth_id: created.user.id,
      email,
      name: name || email.split('@')[0],
      company_id: companyId,
      role: finalRole,
      status: 'Activo',
    }, { onConflict: 'auth_id' });
    if (linkErr) {
      return { statusCode: 500, body: JSON.stringify({ error: 'Usuario creado, pero no se pudo asociar a la empresa: ' + linkErr.message }) };
    }

    return { statusCode: 200, body: JSON.stringify({ success: true, user_id: created.user.id }) };
  } catch (err: any) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message || 'Error interno.' }) };
  }
};
