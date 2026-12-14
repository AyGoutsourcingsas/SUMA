// ============================================================
// SUMA Platform — Servicio del Panel del Superadmin
// Crear empresas, activar/apagar módulos por empresa, resumen 360.
// Todo pasa por RPCs que validan is_superadmin() en la base (seguro).
// ============================================================
import { supabase } from './supabase';
import type { CompanyModuleStatus } from '@/types/domain';

export interface AdminCompany {
  id: string;
  name: string;
  nit: string;
  commercial_name: string | null;
  city: string | null;
  created_at: string;
}

export interface AdminCompanyModule {
  module_id: string;
  name: string;
  status: CompanyModuleStatus;
}

export interface CompanyOverview {
  company: { id: string; name: string; nit: string; city: string | null } | null;
  modules_active: number;
  users: number;
  hr_requests_pending: number;
  last_billing: { period: string; total: number; status: string } | null;
}

/** Lista todas las empresas (el superadmin las ve todas por RLS). */
export async function fetchCompanies(): Promise<AdminCompany[]> {
  const { data, error } = await supabase
    .from('companies')
    .select('id, name, nit, commercial_name, city, created_at')
    .order('name');
  if (error) throw error;
  return (data ?? []) as AdminCompany[];
}

/** Módulos de una empresa con su estado. */
export async function fetchCompanyModules(companyId: string): Promise<AdminCompanyModule[]> {
  const { data, error } = await supabase
    .from('company_modules')
    .select('module_id, name, status')
    .eq('company_id', companyId)
    .order('name');
  if (error) throw error;
  return (data ?? []) as AdminCompanyModule[];
}

/** Crea una empresa (RPC): siembra defaults + crea sus módulos. Devuelve el id. */
export async function createCompany(
  name: string, nit: string, commercialName?: string, city?: string,
): Promise<string> {
  const { data, error } = await supabase.rpc('create_company_admin', {
    p_name: name,
    p_nit: nit,
    p_commercial_name: commercialName ?? null,
    p_city: city ?? null,
  });
  if (error) throw error;
  return data as string;
}

/** Cambia el estado de un módulo de una empresa. */
export async function setCompanyModule(
  companyId: string, moduleId: string, status: CompanyModuleStatus,
): Promise<void> {
  const { error } = await supabase.rpc('set_company_module', {
    p_company: companyId,
    p_module: moduleId,
    p_status: status,
  });
  if (error) throw error;
}

/** Activa TODOS los módulos de una empresa (atajo de pruebas). */
export async function activateAllModules(companyId: string): Promise<void> {
  const { error } = await supabase.rpc('activate_all_modules', { p_company: companyId });
  if (error) throw error;
}

/** Resumen 360 de una empresa (módulos activos, usuarios, cobro, solicitudes RRHH). */
export async function fetchCompanyOverview(companyId: string): Promise<CompanyOverview> {
  const { data, error } = await supabase.rpc('admin_company_overview', { p_company: companyId });
  if (error) throw error;
  return data as CompanyOverview;
}

export interface AdminCompanyUser {
  auth_id: string;
  name: string | null;
  email: string | null;
  role: string;
  status: string;
}

/** Usuarios de una empresa (para el panel del superadmin). */
export async function fetchCompanyUsers(companyId: string): Promise<AdminCompanyUser[]> {
  const { data, error } = await supabase
    .from('company_users')
    .select('auth_id, name, email, role, status')
    .eq('company_id', companyId)
    .order('name');
  if (error) throw error;
  return (data ?? []) as AdminCompanyUser[];
}

// ─────────────────────────────────────────
// Gestión de empresas y usuarios (migración 026)
// ─────────────────────────────────────────

/** Tope de usuarios de una empresa y cuántos tiene (según plan). */
export interface CompanyUserLimit { limit: number; count: number; can_add: boolean }
export async function fetchCompanyUserLimit(companyId: string): Promise<CompanyUserLimit> {
  const { data, error } = await supabase.rpc('company_can_add_user', { p_company: companyId });
  if (error) throw error;
  return data as CompanyUserLimit;
}

/** Edita datos de una empresa. El NIT ahora SÍ es editable (valida unicidad). */
export async function updateCompany(companyId: string, patch: {
  name?: string; nit?: string; commercial_name?: string | null; city?: string | null;
  plan?: string; max_usuarios?: number; max_usuarios_operativos?: number | null;
}): Promise<void> {
  const { error } = await supabase.rpc('admin_update_company', {
    p_company: companyId,
    p_name: patch.name ?? null,
    p_nit: patch.nit ?? null,
    p_commercial_name: patch.commercial_name ?? null,
    p_city: patch.city ?? null,
    p_plan: patch.plan ?? null,
    p_max_usuarios: patch.max_usuarios ?? null,
    p_max_usuarios_operativos: patch.max_usuarios_operativos ?? null,
  });
  if (error) throw error;
}

/** Bloquea o activa un usuario. status: 'Activo' | 'Suspendido' */
export async function setUserStatus(authId: string, status: 'Activo' | 'Suspendido'): Promise<void> {
  const { error } = await supabase.rpc('admin_set_user_status', { p_auth_id: authId, p_status: status });
  if (error) throw error;
}

/** Cambia el rol de un usuario de empresa. */
export async function setUserRole(authId: string, role: 'admin' | 'editor' | 'user' | 'viewer'): Promise<void> {
  const { error } = await supabase.rpc('admin_set_user_role', { p_auth_id: authId, p_role: role });
  if (error) throw error;
}

/** Elimina una empresa y sus datos (cascada). Irreversible. */
export async function deleteCompany(companyId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_company', { p_company: companyId });
  if (error) throw error;
}

/** Elimina un usuario (cuenta + membresía). Va por Cloudflare Function. */
export async function deleteUser(authId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('No hay sesión activa.');
  const res = await fetch('/api/delete-user', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ authId }),
  });
  const raw = await res.text(); let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { /* no JSON */ }
  if (!res.ok) throw new Error(data?.error || raw || `Error ${res.status}.`);
}

// ─────────────────────────────────────────
// Detalle para el resumen 360 (listas, no solo números)
// ─────────────────────────────────────────

export interface CompanyBilling {
  id: string;
  period: string;
  total: number;
  status: string;
  due_date: string | null;
  paid_at: string | null;
}

/** Marca un cobro con un estado (superadmin): pagado/por_cobrar/vencido/anulado. */
export async function setBillingStatusAdmin(
  id: string, status: 'por_cobrar' | 'pagado' | 'vencido' | 'anulado',
): Promise<void> {
  const patch: Record<string, unknown> = { status };
  if (status === 'pagado') patch.paid_at = new Date().toISOString();
  else patch.paid_at = null;   // al desmarcar/otro estado, limpia la fecha de pago
  const { error } = await supabase.from('billings').update(patch).eq('id', id);
  if (error) throw error;
}

/** Historial de cobros de una empresa (más reciente primero). */
export async function fetchCompanyBillings(companyId: string): Promise<CompanyBilling[]> {
  const { data, error } = await supabase
    .from('billings')
    .select('id, period, total, status, due_date, paid_at')
    .eq('company_id', companyId)
    .order('period', { ascending: false });
  if (error) throw error;
  return (data ?? []) as CompanyBilling[];
}

export interface CompanyHrRequestLite {
  id: string;
  type: string;
  status: string;
  employee_name: string | null;
  created_at: string;
}

/** Solicitudes de RRHH de una empresa (para el detalle del resumen). */
export async function fetchCompanyHrRequests(companyId: string): Promise<CompanyHrRequestLite[]> {
  const { data, error } = await supabase
    .from('hr_requests')
    .select('id, type, status, created_at, employees:employee_id(full_name)')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    id: r.id, type: r.type, status: r.status,
    employee_name: r.employees?.full_name ?? null, created_at: r.created_at,
  })) as CompanyHrRequestLite[];
}

// ── Solicitudes de RRHH de TODAS las empresas (consola ops) ──
export interface OpsHrRequest {
  id: string;
  request_no: string | null;
  company_id: string;
  company_name: string | null;
  employee_name: string | null;
  type: string;
  status: string;
  detail: string | null;
  concept_id: string | null;
  concept_name: string | null;
  qty: number | null;
  profile_desc: string | null;
  unit_price: number | null;
  pay_mode: string | null;
  closed_at: string | null;
  created_at: string;
}

/** Todas las solicitudes RRHH (superadmin), con empresa y concepto. */
export async function fetchAllHrRequests(): Promise<OpsHrRequest[]> {
  const { data, error } = await supabase
    .from('hr_requests')
    .select('id, request_no, company_id, type, status, detail, concept_id, qty, profile_desc, unit_price, pay_mode, closed_at, created_at, companies:company_id(name), employees:employee_id(full_name), hr_request_concepts:concept_id(name)')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    id: r.id, request_no: r.request_no ?? null, company_id: r.company_id,
    company_name: r.companies?.name ?? null,
    employee_name: r.employees?.full_name ?? null,
    type: r.type, status: r.status, detail: r.detail ?? null,
    concept_id: r.concept_id ?? null,
    concept_name: r.hr_request_concepts?.name ?? null,
    qty: r.qty ?? null, profile_desc: r.profile_desc ?? null,
    unit_price: r.unit_price ?? null, pay_mode: r.pay_mode ?? null,
    closed_at: r.closed_at ?? null, created_at: r.created_at,
  })) as OpsHrRequest[];
}
