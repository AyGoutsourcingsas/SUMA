// ============================================================
// SUMA Platform — Solicitudes de contratación (alta de clientes)
// Convierte una solicitud pagada en empresa con un clic (superadmin).
// ============================================================
import { supabase } from './supabase';

/**
 * Convierte una solicitud (application) en empresa:
 * crea la company, siembra defaults, activa los módulos contratados y
 * marca la solicitud como 'cuenta_creada'. Devuelve el id de la empresa.
 * (RPC convert_application_to_company — migración 024; valida superadmin.)
 */
export async function convertApplicationToCompany(applicationId: string): Promise<string> {
  const { data, error } = await supabase.rpc('convert_application_to_company', { p_application: applicationId });
  if (error) throw error;
  return data as string;
}
