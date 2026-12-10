// ============================================================
// SUMA Platform — Servicio Nómina + Productividad (ley Colombia)
// Fichaje, incapacidades, parámetros de ley por año, liquidación y recibos.
// ============================================================
import { supabase } from '@/services/supabase';

// ── Fichaje (productividad) ──
export type TimeEvent = 'entrada' | 'break_inicio' | 'break_fin' | 'almuerzo_inicio' | 'almuerzo_fin' | 'salida';

export interface TimeEntry {
  id: string;
  employee_id: string | null;
  event: TimeEvent;
  at: string;
  day: string;
  note: string | null;
}

export async function punch(companyId: string, employeeId: string | null, event: TimeEvent): Promise<void> {
  const { error } = await supabase.from('time_entries').insert({
    company_id: companyId, employee_id: employeeId, event,
  });
  if (error) throw error;
}

export async function fetchTimeEntries(employeeId: string, day?: string): Promise<TimeEntry[]> {
  let q = supabase.from('time_entries').select('*').eq('employee_id', employeeId).order('at');
  if (day) q = q.eq('day', day);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as TimeEntry[];
}

/** Fichajes de un empleado en un rango de días (para filtros por mes). */
export async function fetchTimeEntriesRange(employeeId: string, fromDay: string, toDay: string): Promise<TimeEntry[]> {
  const { data, error } = await supabase
    .from('time_entries')
    .select('*')
    .eq('employee_id', employeeId)
    .gte('day', fromDay)
    .lte('day', toDay)
    .order('at');
  if (error) throw error;
  return (data ?? []) as TimeEntry[];
}

/** Agrupa fichajes por día y calcula horas trabajadas de cada día. */
export function hoursByDay(entries: TimeEntry[]): { day: string; hours: number; events: number }[] {
  const byDay = new Map<string, TimeEntry[]>();
  for (const e of entries) {
    const arr = byDay.get(e.day) ?? [];
    arr.push(e);
    byDay.set(e.day, arr);
  }
  return [...byDay.entries()]
    .map(([day, es]) => ({ day, hours: computeWorkedHours(es), events: es.length }))
    .sort((a, b) => (a.day < b.day ? 1 : -1));
}

/** Calcula horas trabajadas de un día a partir de los fichajes (entrada→salida menos pausas). */
export function computeWorkedHours(entries: TimeEntry[]): number {
  const t = (e?: TimeEntry) => (e ? new Date(e.at).getTime() : 0);
  const entrada = entries.find((e) => e.event === 'entrada');
  const salida = [...entries].reverse().find((e) => e.event === 'salida');
  if (!entrada || !salida) return 0;
  let ms = t(salida) - t(entrada);
  // restar pausas (break y almuerzo)
  const pair = (ini: TimeEvent, fin: TimeEvent) => {
    const a = entries.find((e) => e.event === ini); const b = entries.find((e) => e.event === fin);
    if (a && b) ms -= (t(b) - t(a));
  };
  pair('break_inicio', 'break_fin');
  pair('almuerzo_inicio', 'almuerzo_fin');
  return Math.max(0, ms / 3_600_000);
}

// ── Novedades (antes "incapacidades"): incapacidad, licencias, luto… ──
export type IncapacityStatus = 'pendiente' | 'aprobada' | 'rechazada';

export interface Incapacity {
  id: string;
  employee_id: string;
  employee_name?: string;
  kind: string;
  date_from: string;
  date_to: string;
  days: number;
  status: IncapacityStatus;
  note: string | null;
  file_url: string | null;
  day_basis?: string | null;
}

/** Catálogo de tipos de novedad (de la ley, editable por el superadmin). */
export interface NovedadParam {
  kind: string;
  label: string;
  default_days: number | null;
  day_basis: 'calendario' | 'habiles';
  paid_by: string;
  requires_file: boolean;
  sort_order: number;
}

/** Tipos de novedad vigentes para la empresa/año (empresa > global). */
export async function fetchNovedadParams(companyId: string, year: number): Promise<NovedadParam[]> {
  const { data, error } = await supabase.rpc('novedad_params_effective', { p_company: companyId, p_year: year });
  if (error) throw error;
  return ((data ?? []) as NovedadParam[]).sort((a, b) => a.sort_order - b.sort_order);
}

/** Días calendario entre dos fechas (ambas inclusive). */
export function calendarDays(from: string, to: string): number {
  if (!from || !to) return 0;
  const a = new Date(from); const b = new Date(to);
  const ms = b.getTime() - a.getTime();
  return ms < 0 ? 0 : Math.round(ms / 86_400_000) + 1;
}

/** Días hábiles (lun–vie) entre dos fechas, ambas inclusive. */
export function businessDays(from: string, to: string): number {
  if (!from || !to) return 0;
  let count = 0;
  const d = new Date(from); const end = new Date(to);
  while (d <= end) {
    const dow = d.getDay(); // 0=dom, 6=sab
    if (dow !== 0 && dow !== 6) count++;
    d.setDate(d.getDate() + 1);
  }
  return count;
}

/** Fecha fin sugerida sumando N días (calendario o hábiles) a una fecha inicio. */
export function addDays(from: string, days: number, basis: 'calendario' | 'habiles'): string {
  if (!from || !days) return '';
  const d = new Date(from);
  if (basis === 'calendario') {
    d.setDate(d.getDate() + (days - 1)); // inclusive
    return d.toISOString().slice(0, 10);
  }
  // hábiles: avanzar contando solo lun–vie
  let remaining = days;
  // el primer día cuenta si es hábil
  while (remaining > 1) {
    d.setDate(d.getDate() + 1);
    const dow = d.getDay();
    if (dow !== 0 && dow !== 6) remaining--;
  }
  return d.toISOString().slice(0, 10);
}

export async function fetchIncapacities(): Promise<Incapacity[]> {
  const { data, error } = await supabase
    .from('incapacities')
    .select('*, employees:employee_id(full_name)')
    .order('date_from', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ ...r, employee_name: r.employees?.full_name ?? null })) as Incapacity[];
}

export async function createIncapacity(companyId: string, input: {
  employee_id: string; kind: string; date_from: string; date_to: string;
  note?: string | null; file_url?: string | null; day_basis?: string | null;
}): Promise<void> {
  const { error } = await supabase.from('incapacities').insert({ company_id: companyId, ...input });
  if (error) throw error;
}

export async function setIncapacityStatus(id: string, status: IncapacityStatus): Promise<void> {
  const { error } = await supabase.from('incapacities').update({ status }).eq('id', id);
  if (error) throw error;
}

/**
 * Sube el soporte (PDF/imagen) de una novedad al bucket 'novedades'.
 * El path empieza por el company_id (lo exige la policy de Storage).
 * Devuelve el path guardado (file_url).
 */
export async function uploadNovedadFile(companyId: string, file: File): Promise<string> {
  const ext = file.name.split('.').pop() || 'pdf';
  const path = `${companyId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from('novedades').upload(path, file, { upsert: false });
  if (error) throw error;
  return path;
}

/** URL firmada temporal para ver/descargar un soporte. */
export async function signedNovedadUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('novedades').createSignedUrl(path, 60 * 10);
  if (error) return null;
  return data?.signedUrl ?? null;
}

// ── Parámetros de ley por año ──
export interface PayrollParams {
  id: string;
  company_id: string | null;
  year: number;
  smmlv: number;
  transport_aid_value: number;
  uvt: number;
  health_employee_pct: number;
  pension_employee_pct: number;
  [k: string]: unknown;
}

export async function fetchPayrollParams(companyId: string, year: number): Promise<PayrollParams | null> {
  const { data, error } = await supabase
    .from('payroll_params')
    .select('*')
    .or(`company_id.eq.${companyId},company_id.is.null`)
    .eq('year', year)
    .order('company_id', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as PayrollParams) ?? null;
}

/** Guarda (crea o actualiza) los parámetros de la empresa para un año. */
export async function savePayrollParams(companyId: string, year: number, values: Partial<PayrollParams>): Promise<void> {
  const { error } = await supabase
    .from('payroll_params')
    .upsert({ company_id: companyId, year, ...values }, { onConflict: 'company_id,year' });
  if (error) throw error;
}

// ── Liquidación y recibos ──
export interface Payslip {
  id: string;
  employee_id: string;
  employee_name: string;
  employee_email?: string | null;
  worked_days: number;
  incap_days: number;
  devengado: Record<string, number>;
  deducido: Record<string, number>;
  provisiones: Record<string, number>;
  total_devengado: number;
  total_deducido: number;
  neto_pagar: number;
  sent_at: string | null;
}

export interface PayrollRun {
  id: string;
  period: string;
  status: string;
  total_devengado: number;
  total_deducido: number;
  total_neto: number;
}

export async function runPayroll(companyId: string, period: string, year: number): Promise<{ run_id: string; total_neto: number }> {
  const { data, error } = await supabase.rpc('run_payroll', { p_company: companyId, p_period: period, p_year: year });
  if (error) throw error;
  return data as { run_id: string; total_neto: number };
}

export async function fetchPayrollRuns(): Promise<PayrollRun[]> {
  const { data, error } = await supabase.from('payroll_runs').select('*').order('period', { ascending: false });
  if (error) throw error;
  return (data ?? []) as PayrollRun[];
}

export async function fetchPayslips(runId: string): Promise<Payslip[]> {
  const { data, error } = await supabase
    .from('payslips')
    .select('*, employees:employee_id(email)')
    .eq('run_id', runId)
    .order('employee_name');
  if (error) throw error;
  return (data ?? []).map((p: any) => ({ ...p, employee_email: p.employees?.email ?? null })) as Payslip[];
}

/** Marca un recibo como enviado (guarda la fecha). */
export async function markPayslipSent(id: string): Promise<void> {
  const { error } = await supabase.from('payslips').update({ sent_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}
