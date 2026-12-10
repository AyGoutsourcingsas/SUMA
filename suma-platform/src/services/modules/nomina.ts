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

// ── Incapacidades ──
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
  employee_id: string; kind: string; date_from: string; date_to: string; note?: string | null;
}): Promise<void> {
  const { error } = await supabase.from('incapacities').insert({ company_id: companyId, ...input });
  if (error) throw error;
}

export async function setIncapacityStatus(id: string, status: IncapacityStatus): Promise<void> {
  const { error } = await supabase.from('incapacities').update({ status }).eq('id', id);
  if (error) throw error;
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
