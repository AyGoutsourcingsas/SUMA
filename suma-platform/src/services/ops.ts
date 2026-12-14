// ============================================================
// SUMA — Servicios de la Consola SUMA (dashboard, PQRS, tareas, calendario,
// notificaciones). Todo reservado al superadmin (validado por RLS/RPC).
// ============================================================
import { supabase } from '@/services/supabase';

// ── Dashboard ──
export interface DashboardSummary {
  empresas_total: number; empresas_activas: number; empresas_suspendidas: number; empresas_canceladas: number;
  ingreso_mes: number; ingreso_anio: number; por_cobrar: number; vencido: number;
  pqrs_abiertos: number; mes: string; anio: string;
}
export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const { data, error } = await supabase.rpc('ops_dashboard_summary');
  if (error) throw error;
  return data as DashboardSummary;
}
export async function fetchRevenueByMonth(): Promise<{ period: string; total: number }[]> {
  const { data, error } = await supabase.rpc('ops_revenue_by_month');
  if (error) throw error;
  return (data ?? []) as { period: string; total: number }[];
}
export async function fetchModulesSold(): Promise<{ module_id: string; name: string; empresas: number }[]> {
  const { data, error } = await supabase.rpc('ops_modules_sold');
  if (error) throw error;
  return (data ?? []) as { module_id: string; name: string; empresas: number }[];
}
export interface CompanyStatusRow {
  company_id: string; name: string; nit: string; sub_status: string;
  next_amount: number; last_paid_period: string | null; pending: number;
}
export async function fetchCompaniesStatus(): Promise<CompanyStatusRow[]> {
  const { data, error } = await supabase.rpc('ops_companies_status');
  if (error) throw error;
  return (data ?? []) as CompanyStatusRow[];
}

// ── Datos granulares para filtros tipo Power BI del dashboard ──
export interface PaidBillingRow {
  company_id: string; company_name: string; period: string; total: number; paid_at: string | null;
}
/** Pagos (billings pagados) con empresa y periodo, para cruces del dashboard. */
export async function fetchPaidBillings(): Promise<PaidBillingRow[]> {
  const { data, error } = await supabase
    .from('billings')
    .select('company_id, period, total, paid_at, companies:company_id(name)')
    .eq('status', 'pagado');
  if (error) throw error;
  return (data ?? []).map((b: any) => ({
    company_id: b.company_id, company_name: b.companies?.name ?? '—',
    period: b.period, total: Number(b.total) || 0, paid_at: b.paid_at,
  })) as PaidBillingRow[];
}

export interface CompanyModuleRow { company_id: string; company_name: string; module_id: string }
/** Módulos activos por empresa (para el cruce módulo → empresas). */
export async function fetchCompanyModules(): Promise<CompanyModuleRow[]> {
  const { data, error } = await supabase
    .from('company_modules')
    .select('company_id, module_id, status, companies:company_id(name)')
    .in('status', ['activo', 'en_prueba']);
  if (error) throw error;
  return (data ?? []).map((m: any) => ({
    company_id: m.company_id, company_name: m.companies?.name ?? '—', module_id: m.module_id,
  })) as CompanyModuleRow[];
}

// ── PQRS ──
export type PqrsType = 'peticion' | 'queja' | 'reclamo' | 'sugerencia' | 'soporte' | 'incidente';
export type PqrsStatus = 'abierto' | 'en_progreso' | 'en_espera' | 'resuelto' | 'cerrado';
export type PqrsPriority = 'baja' | 'media' | 'alta' | 'critica';

export const PQRS_TYPE_LABEL: Record<PqrsType, string> = {
  peticion: 'Petición', queja: 'Queja', reclamo: 'Reclamo', sugerencia: 'Sugerencia', soporte: 'Soporte', incidente: 'Incidente',
};
export const PQRS_STATUS_LABEL: Record<PqrsStatus, string> = {
  abierto: 'Abierto', en_progreso: 'En progreso', en_espera: 'En espera', resuelto: 'Resuelto', cerrado: 'Cerrado',
};

export interface PqrsTicket {
  id: string; ticket_no: string; company_id: string | null; company_name?: string;
  type: PqrsType; priority: PqrsPriority; status: PqrsStatus;
  subject: string; description: string | null; created_by_email: string | null;
  due_date: string | null; resolution: string | null; resolved_at: string | null;
  created_at: string;
}
export interface PqrsComment {
  id: string; ticket_id: string; author_email: string | null; is_staff: boolean;
  body: string; file_url: string | null; created_at: string;
}

export async function fetchTickets(status?: PqrsStatus): Promise<PqrsTicket[]> {
  let q = supabase.from('pqrs_tickets').select('*, companies(name)').order('created_at', { ascending: false });
  if (status) q = q.eq('status', status);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((t: any) => ({ ...t, company_name: t.companies?.name ?? null })) as PqrsTicket[];
}
export async function createTicket(input: {
  company_id?: string | null; type: PqrsType; priority: PqrsPriority; subject: string; description?: string;
}): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase.from('pqrs_tickets').insert({
    ...input, created_by: user?.id, created_by_email: user?.email,
  });
  if (error) throw error;
}
export async function updateTicket(id: string, patch: Record<string, unknown>): Promise<void> {
  const payload: Record<string, unknown> = { ...patch };
  if (patch.status === 'resuelto') payload.resolved_at = new Date().toISOString();
  const { error } = await supabase.from('pqrs_tickets').update(payload).eq('id', id);
  if (error) throw error;
}
export async function fetchComments(ticketId: string): Promise<PqrsComment[]> {
  const { data, error } = await supabase.from('pqrs_comments').select('*').eq('ticket_id', ticketId).order('created_at');
  if (error) throw error;
  return (data ?? []) as PqrsComment[];
}
export async function addComment(ticketId: string, body: string, isStaff: boolean, fileUrl?: string | null): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase.from('pqrs_comments').insert({
    ticket_id: ticketId, body, is_staff: isStaff, author_id: user?.id, author_email: user?.email, file_url: fileUrl ?? null,
  });
  if (error) throw error;
}

// ── Mis Tareas ──
export type OpsTaskStatus = 'pendiente' | 'en_progreso' | 'hecha';
export interface OpsTask {
  id: string; title: string; detail: string | null; status: OpsTaskStatus;
  priority: PqrsPriority; due_date: string | null; source: string | null; created_at: string;
  action_url?: string | null; company_id?: string | null; closed_at?: string | null;
  task_no?: string | null;
}
/** Genera tareas automáticas idempotentes (SMLV del año, cobros del mes,
 *  cobros por empresa 3 días antes del corte). */
export async function ensureAutoTasks(): Promise<void> {
  await supabase.rpc('ensure_auto_tasks').then(() => undefined, () => undefined);
  await supabase.rpc('ensure_billing_tasks').then(() => undefined, () => undefined);
  // Recordatorio anual de SMLV en el portal de cada empresa (no en ops).
  await supabase.rpc('ensure_company_year_tasks').then(() => undefined, () => undefined);
  // Tareas de aprobación de cobro (cuando entra la ventana: send_date - 1).
  await supabase.rpc('ensure_approval_tasks').then(() => undefined, () => undefined);
}

export async function fetchOpsTasks(): Promise<OpsTask[]> {
  await ensureAutoTasks();   // crea las automáticas si faltan
  const { data, error } = await supabase.from('ops_tasks').select('*').order('due_date', { nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as OpsTask[];
}
export async function createOpsTask(input: { title: string; detail?: string; priority?: PqrsPriority; due_date?: string | null; source?: string }): Promise<void> {
  const { error } = await supabase.from('ops_tasks').insert({ ...input, source: input.source ?? 'manual' });
  if (error) throw error;
}
export async function updateOpsTask(id: string, patch: Partial<OpsTask>): Promise<void> {
  const { error } = await supabase.from('ops_tasks').update(patch).eq('id', id);
  if (error) throw error;
}
// Nota: no exponemos borrado de tareas. Las tareas son información importante
// (auditoría/seguimiento); se completan o reabren, no se eliminan.

// ── Calendario ──
export interface OpsEvent {
  id: string; title: string; description: string | null; company_id: string | null;
  starts_at: string; ends_at: string | null; location: string | null; meeting_url: string | null;
}
export async function fetchOpsEvents(fromISO?: string, toISO?: string): Promise<OpsEvent[]> {
  let q = supabase.from('ops_events').select('*').order('starts_at');
  if (fromISO) q = q.gte('starts_at', fromISO);
  if (toISO) q = q.lte('starts_at', toISO);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as OpsEvent[];
}

// Entrada unificada del calendario: un evento real o un "deadline" derivado
// de una tarea, un PQRS o una solicitud RRHH. Los deadlines son de solo lectura.
export type CalKind = 'reunion' | 'evento' | 'tarea' | 'pqrs' | 'rrhh' | 'recordatorio';

export interface CalItem {
  id: string;
  kind: CalKind;
  title: string;
  description: string | null;
  start: string;            // ISO
  end: string | null;       // ISO
  location: string | null;
  meeting_url: string | null;
  editable: boolean;        // true solo para eventos reales (ops_events)
  link: string | null;      // ruta interna para "ir" al origen
}

// Clasifica un evento real por su contenido (reunión si tiene link/sala).
function eventKind(e: OpsEvent): CalKind {
  return e.meeting_url || e.location ? 'reunion' : 'evento';
}

/**
 * Trae TODO lo que cae en un rango para pintar el calendario: eventos reales
 * + deadlines de tareas (ops_tasks.due_date), PQRS (due_date) y solicitudes
 * RRHH (date_from de vacaciones). Los deadlines no se editan desde aquí.
 */
export async function fetchCalendarItems(fromISO: string, toISO: string): Promise<CalItem[]> {
  const fromDate = fromISO.slice(0, 10);
  const toDate = toISO.slice(0, 10);

  const rows = async (p: PromiseLike<{ data: unknown }>): Promise<any[]> => {
    try { const { data } = await p; return (data as any[]) ?? []; } catch { return []; }
  };

  const [evs, tasks, tickets, hr] = await Promise.all([
    fetchOpsEvents(fromISO, toISO).catch(() => [] as OpsEvent[]),
    rows(supabase.from('ops_tasks').select('id,title,detail,due_date,status')
      .gte('due_date', fromDate).lte('due_date', toDate).neq('status', 'hecha')),
    rows(supabase.from('pqrs_tickets').select('id,ticket_no,subject,due_date,status')
      .gte('due_date', fromDate).lte('due_date', toDate).not('status', 'in', '("resuelto","cerrado")')),
    rows(supabase.from('hr_requests').select('id,type,date_from,detail,status')
      .gte('date_from', fromDate).lte('date_from', toDate)),
  ]);

  const items: CalItem[] = [];

  for (const e of evs as OpsEvent[]) {
    items.push({
      id: `ev-${e.id}`, kind: eventKind(e), title: e.title, description: e.description,
      start: e.starts_at, end: e.ends_at, location: e.location, meeting_url: e.meeting_url,
      editable: true, link: null,
    });
  }
  for (const t of tasks as any[]) {
    items.push({
      id: `task-${t.id}`, kind: 'tarea', title: `Tarea: ${t.title}`, description: t.detail ?? null,
      start: `${t.due_date}T09:00:00`, end: null, location: null, meeting_url: null,
      editable: false, link: '/ops/tareas',
    });
  }
  for (const t of tickets as any[]) {
    items.push({
      id: `pqrs-${t.id}`, kind: 'pqrs', title: `PQRS ${t.ticket_no}: ${t.subject}`, description: null,
      start: `${t.due_date}T09:00:00`, end: null, location: null, meeting_url: null,
      editable: false, link: '/ops/pqrs',
    });
  }
  for (const r of hr as any[]) {
    items.push({
      id: `rrhh-${r.id}`, kind: 'rrhh', title: `RRHH: ${String(r.type).replace(/_/g, ' ')}`, description: r.detail ?? null,
      start: `${r.date_from}T09:00:00`, end: null, location: null, meeting_url: null,
      editable: false, link: null,
    });
  }
  return items;
}
export async function createOpsEvent(input: Omit<OpsEvent, 'id'>): Promise<void> {
  const { error } = await supabase.from('ops_events').insert(input);
  if (error) throw error;
}
export async function deleteOpsEvent(id: string): Promise<void> {
  const { error } = await supabase.from('ops_events').delete().eq('id', id);
  if (error) throw error;
}

// ── Notificaciones ──
export interface OpsNotification {
  id: string; kind: string; title: string; body: string | null; link: string | null; read: boolean; created_at: string;
}
export async function fetchNotifications(): Promise<OpsNotification[]> {
  const { data, error } = await supabase.from('ops_notifications').select('*').order('created_at', { ascending: false }).limit(30);
  if (error) throw error;
  return (data ?? []) as OpsNotification[];
}
export async function markNotificationRead(id: string): Promise<void> {
  await supabase.from('ops_notifications').update({ read: true }).eq('id', id);
}
export async function markAllNotificationsRead(): Promise<void> {
  await supabase.from('ops_notifications').update({ read: true }).eq('read', false);
}
