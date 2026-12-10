// ============================================================
// SUMA Platform — Servicio del módulo RRHH
// Empleados + buzón de solicitudes (vacaciones, desprendibles,
// certificados, afiliación a seguridad social).
// ============================================================
import { supabase } from '@/services/supabase';

export interface Employee {
  id: string;
  company_id: string;
  code: string | null;
  full_name: string;
  doc_id: string | null;
  position: string | null;
  area: string | null;
  contract_type: string | null;
  start_date: string | null;
  base_salary: number | null;
  status: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  auth_id: string | null;   // login del empleado (si tiene acceso)
}

export type EmployeeInput = Omit<Employee, 'id' | 'company_id' | 'auth_id'>;

export type HrRequestType = 'vacaciones' | 'desprendible' | 'certificado_laboral' | 'certificado_ingresos' | 'afiliacion_ss' | 'otro';
export type HrRequestStatus = 'pendiente' | 'en_tramite' | 'aprobada' | 'rechazada' | 'tramitada';

export const REQUEST_TYPE_LABEL: Record<HrRequestType, string> = {
  vacaciones: 'Vacaciones',
  desprendible: 'Desprendible de pago',
  certificado_laboral: 'Certificado laboral',
  certificado_ingresos: 'Certificado de ingresos',
  afiliacion_ss: 'Afiliación seguridad social',
  otro: 'Otro',
};

export const REQUEST_STATUS_LABEL: Record<HrRequestStatus, string> = {
  pendiente: 'Pendiente',
  en_tramite: 'En trámite',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada',
  tramitada: 'Tramitada',
};

export interface HrRequest {
  id: string;
  company_id: string;
  employee_id: string | null;
  employee_name?: string;
  type: HrRequestType;
  status: HrRequestStatus;
  date_from: string | null;
  date_to: string | null;
  detail: string | null;
  resolution: string | null;
  extra_cost: number | null;
  billed: boolean;
  created_at: string;
}

export type HrRequestInput = {
  employee_id?: string | null;
  type: HrRequestType;
  status?: HrRequestStatus;
  date_from?: string | null;
  date_to?: string | null;
  detail?: string | null;
  resolution?: string | null;
  extra_cost?: number | null;
};

// ── Empleados ──
export async function fetchEmployees(): Promise<Employee[]> {
  const { data, error } = await supabase.from('employees').select('*').order('full_name');
  if (error) throw error;
  return (data ?? []) as Employee[];
}

export async function createEmployee(companyId: string, input: EmployeeInput): Promise<void> {
  const { error } = await supabase.from('employees').insert({ company_id: companyId, ...input });
  if (error) throw error;
}

export async function updateEmployee(id: string, patch: Partial<EmployeeInput>): Promise<void> {
  const { error } = await supabase.from('employees').update(patch).eq('id', id);
  if (error) throw error;
}

export async function deleteEmployee(id: string): Promise<void> {
  const { error } = await supabase.from('employees').delete().eq('id', id);
  if (error) throw error;
}

// ── Solicitudes ──
export async function fetchHrRequests(): Promise<HrRequest[]> {
  const { data, error } = await supabase
    .from('hr_requests')
    .select('*, employees:employee_id(full_name)')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ ...r, employee_name: r.employees?.full_name ?? null })) as HrRequest[];
}

export async function createHrRequest(companyId: string, input: HrRequestInput): Promise<void> {
  const { error } = await supabase.from('hr_requests').insert({ company_id: companyId, ...input });
  if (error) throw error;
}

export async function updateHrRequest(id: string, patch: Partial<HrRequestInput>): Promise<void> {
  const { error } = await supabase.from('hr_requests').update(patch).eq('id', id);
  if (error) throw error;
}

/** Factura una afiliación (superadmin): marca tramitada y genera el cargo en Cobros. */
export async function billHrRequest(requestId: string, period: string): Promise<{ facturado: boolean; valor: number }> {
  const { data, error } = await supabase.rpc('bill_hr_request', { p_request: requestId, p_period: period });
  if (error) throw error;
  return data as { facturado: boolean; valor: number };
}

/** Próximo código de empleado sugerido (EMP-001, EMP-002…) para la empresa. */
export async function nextEmployeeCode(companyId: string): Promise<string> {
  const { data, error } = await supabase.rpc('next_employee_code', { p_company: companyId });
  if (error) return '';
  return (data as string) ?? '';
}

/**
 * Crea un ACCESO (login) para un empleado: cuenta Auth + company_users +
 * vincula employees.auth_id. Va por Netlify Function con service_role.
 */
export async function createEmployeeAccess(input: {
  employeeId: string;
  email: string;
  password: string;
  name?: string;
  companyId: string;
  role?: 'admin' | 'editor' | 'user' | 'viewer';
}): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('No hay sesión activa.');

  const res = await fetch('/.netlify/functions/create-employee-access', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(input),
  });
  const raw = await res.text();
  let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { /* no JSON */ }
  if (!res.ok) {
    if (res.status === 404) throw new Error('La función create-employee-access no está desplegada. Haz "Clear cache and deploy" en Netlify.');
    throw new Error(data?.error || raw || `Error ${res.status}.`);
  }
}
