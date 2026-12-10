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
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'No se pudo crear el usuario.');
}
