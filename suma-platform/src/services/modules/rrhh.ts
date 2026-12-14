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
export type HrRequestStatus = 'pendiente' | 'en_tramite' | 'aprobada' | 'rechazada' | 'tramitada' | 'finalizada';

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
  finalizada: 'Finalizada',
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
  concept_id?: string | null;
  closed_at?: string | null;
  request_no?: string | null;
  qty?: number | null;
  profile_desc?: string | null;
  unit_price?: number | null;
  pay_mode?: 'siguiente_factura' | 'inmediato' | null;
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
  concept_id?: string | null;
  qty?: number | null;
  profile_desc?: string | null;
  unit_price?: number | null;
  pay_mode?: 'siguiente_factura' | 'inmediato';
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

  const res = await fetch('/api/create-employee-access', {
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

// ============================================================
// Workflow de RRHH con plantillas por concepto (migración 038)
// ============================================================

export type HrTaskStatus = 'pendiente' | 'en_progreso' | 'hecha';

export interface HrConcept {
  id: string;
  company_id: string | null;   // null = global
  name: string;
  description: string | null;
  active: boolean;
  unit_price?: number | null;  // precio del servicio (C1)
}

export interface HrTemplateItem {
  id: string;
  concept_id: string;
  position: number;
  title: string;
  description: string | null;
  notify_client: boolean;
}

export interface HrRequestTask {
  id: string;
  request_id: string;
  company_id: string;
  template_item_id: string | null;
  position: number;
  title: string;
  description: string | null;
  notify_client: boolean;
  status: HrTaskStatus;
  done_at: string | null;
  notes: string | null;
}

// ── Conceptos (procesos) y sus plantillas ──
export async function fetchHrConcepts(): Promise<HrConcept[]> {
  const { data, error } = await supabase
    .from('hr_request_concepts').select('*').eq('active', true).order('name');
  if (error) throw error;
  return (data ?? []) as HrConcept[];
}

export async function createHrConcept(input: { name: string; description?: string; company_id?: string | null }): Promise<string> {
  const { data, error } = await supabase
    .from('hr_request_concepts')
    .insert({ name: input.name, description: input.description ?? null, company_id: input.company_id ?? null })
    .select('id').single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export async function fetchTemplateItems(conceptId: string): Promise<HrTemplateItem[]> {
  const { data, error } = await supabase
    .from('hr_concept_template_items').select('*').eq('concept_id', conceptId).order('position');
  if (error) throw error;
  return (data ?? []) as HrTemplateItem[];
}

/** Reemplaza los pasos de la plantilla de un concepto (borra e inserta). */
export async function saveTemplateItems(
  conceptId: string,
  items: { position: number; title: string; description?: string | null; notify_client?: boolean }[],
): Promise<void> {
  const del = await supabase.from('hr_concept_template_items').delete().eq('concept_id', conceptId);
  if (del.error) throw del.error;
  if (items.length === 0) return;
  const rows = items.map((it) => ({
    concept_id: conceptId, position: it.position, title: it.title,
    description: it.description ?? null, notify_client: it.notify_client ?? true,
  }));
  const { error } = await supabase.from('hr_concept_template_items').insert(rows);
  if (error) throw error;
}

// ── Tareas de una solicitud ──
export async function fetchRequestTasks(requestId: string): Promise<HrRequestTask[]> {
  const { data, error } = await supabase
    .from('hr_request_tasks').select('*').eq('request_id', requestId).order('position');
  if (error) throw error;
  return (data ?? []) as HrRequestTask[];
}

/** Cambia el estado de una tarea; devuelve el progreso (done/total). */
export async function setRequestTaskStatus(taskId: string, status: HrTaskStatus): Promise<{ request_id: string; done: number; total: number }> {
  const { data, error } = await supabase.rpc('hr_set_task_status', { p_task: taskId, p_status: status });
  if (error) throw error;
  return data as { request_id: string; done: number; total: number };
}
