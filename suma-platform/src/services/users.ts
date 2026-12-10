// ============================================================
// SUMA Platform — Crear usuarios de empresas (vía función serverless)
// Llama a /.netlify/functions/create-user, que usa la service_role en
// el servidor (nunca en el navegador) y valida que seas superadmin.
// ============================================================
import { supabase } from './supabase';

export interface NewUserInput {
  email: string;
  password: string;
  name?: string;
  companyId: string;
  role?: 'admin' | 'editor' | 'user' | 'viewer';
}

export async function createCompanyUser(input: NewUserInput): Promise<void> {
  // Token de la sesión actual (para que la función valide que soy superadmin).
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('No hay sesión activa.');

  const res = await fetch('/.netlify/functions/create-user', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });

  // Leer la respuesta como texto primero, para mostrar el detalle real
  // aunque no sea JSON (ej. 404 = función no desplegada).
  const raw = await res.text();
  let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { /* no es JSON */ }

  if (!res.ok) {
    if (res.status === 404) {
      throw new Error('La función create-user no está desplegada. Haz "Clear cache and deploy" en Netlify.');
    }
    const detail = data?.error
      || (data?.tiene_service_key === false ? 'Falta SUPABASE_SERVICE_ROLE_KEY en Netlify (o no se redesplegó).' : '')
      || (data?.tiene_url === false ? 'Falta VITE_SUPABASE_URL en Netlify.' : '')
      || raw
      || `Error ${res.status}.`;
    throw new Error(detail);
  }
}

/**
 * El superadmin fija una contraseña temporal para un usuario (olvido/bloqueo).
 * Va por Netlify Function con service_role (nunca en el navegador).
 */
export async function resetUserPassword(authId: string, password: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('No hay sesión activa.');

  const res = await fetch('/.netlify/functions/reset-user-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ authId, password }),
  });
  const raw = await res.text();
  let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { /* no es JSON */ }
  if (!res.ok) {
    if (res.status === 404) throw new Error('La función reset-user-password no está desplegada. Haz "Clear cache and deploy" en Netlify.');
    throw new Error(data?.error || raw || `Error ${res.status}.`);
  }
}
