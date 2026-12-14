// ============================================================
// SUMA Platform — Servicio del módulo Cobros
// Precio por módulo (global) + mensualidades por empresa.
// Gestión reservada al superadmin (lo valida la RLS/RPC).
// ============================================================
import { supabase } from '@/services/supabase';

export interface ModulePrice {
  module_id: string;
  name: string;
  price_monthly: number;
  price_annual: number | null;
  is_active: boolean;
  updated_at: string;
}

export type BillingStatus = 'por_cobrar' | 'pagado' | 'vencido' | 'anulado';

export const BILLING_STATUS_LABEL: Record<BillingStatus, string> = {
  por_cobrar: 'Por cobrar',
  pagado: 'Pagado',
  vencido: 'Vencido',
  anulado: 'Anulado',
};

export interface BillingItem {
  id: string;
  kind: 'modulo' | 'extra';
  module_id: string | null;
  description: string;
  qty: number;
  unit_price: number;
  amount: number;
}

export interface Billing {
  id: string;
  company_id: string;
  period: string;
  total: number;
  status: BillingStatus;
  due_date: string | null;
  paid_at: string | null;
  note: string | null;
  created_at: string;
  company_name?: string;
  billing_items?: BillingItem[];
  // Campos de ciclo (migración 030): fechas de corte y ventana de pago.
  period_start?: string | null;
  period_end?: string | null;
  cutoff_date?: string | null;
  pay_from?: string | null;
  pay_to?: string | null;
}

// ── Precios por módulo ──
export async function fetchModulePrices(): Promise<ModulePrice[]> {
  const { data, error } = await supabase.from('module_prices').select('*').order('name');
  if (error) throw error;
  return (data ?? []) as ModulePrice[];
}

export async function updateModulePrice(moduleId: string, patch: Partial<ModulePrice>): Promise<void> {
  const { error } = await supabase
    .from('module_prices')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('module_id', moduleId);
  if (error) throw error;
}

// ── Conceptos de cobro (afiliaciones, contratos…) con precio editable ──
export interface ChargeConcept {
  id: string;
  name: string;
  unit_price: number;
  is_active: boolean;
  sort_order: number;
}

export async function fetchChargeConcepts(): Promise<ChargeConcept[]> {
  const { data, error } = await supabase
    .from('charge_concepts').select('*').eq('is_active', true).order('sort_order');
  if (error) throw error;
  return (data ?? []) as ChargeConcept[];
}

/** Todos (activos e inactivos) para administrarlos en la consola. */
export async function fetchAllChargeConcepts(): Promise<ChargeConcept[]> {
  const { data, error } = await supabase
    .from('charge_concepts').select('*').order('sort_order');
  if (error) throw error;
  return (data ?? []) as ChargeConcept[];
}

export async function upsertChargeConcept(c: Partial<ChargeConcept> & { name: string; unit_price: number }): Promise<void> {
  const payload: any = { name: c.name, unit_price: c.unit_price, sort_order: c.sort_order ?? 100, is_active: c.is_active ?? true };
  if (c.id) payload.id = c.id;
  const { error } = await supabase.from('charge_concepts').upsert(payload);
  if (error) throw error;
}

export async function deleteChargeConcept(id: string): Promise<void> {
  const { error } = await supabase.from('charge_concepts').delete().eq('id', id);
  if (error) throw error;
}

// ── Cobros ──
export async function fetchBillings(period?: string): Promise<Billing[]> {
  let q = supabase
    .from('billings')
    .select('*, companies(name), billing_items(*)')
    .order('period', { ascending: false });
  if (period) q = q.eq('period', period);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((b: any) => ({
    ...b,
    company_name: b.companies?.name ?? '—',
    billing_items: b.billing_items ?? [],
  })) as Billing[];
}

/** Genera los cobros del periodo (YYYY-MM) para todas las empresas (superadmin). */
export async function generateBillings(period: string): Promise<{ periodo: string; creados: number; omitidos: number }> {
  const { data, error } = await supabase.rpc('generate_billings', { p_period: period });
  if (error) throw error;
  return data as { periodo: string; creados: number; omitidos: number };
}

/** Marca un cobro como pagado / otro estado (superadmin). */
export async function setBillingStatus(id: string, status: BillingStatus): Promise<void> {
  const patch: Record<string, unknown> = { status };
  // Marcar pagado sella la fecha; desmarcar (cualquier otro estado) la limpia.
  patch.paid_at = status === 'pagado' ? new Date().toISOString() : null;
  const { error } = await supabase.from('billings').update(patch).eq('id', id);
  if (error) throw error;
}

// ── Suscripciones y autopago (Wompi) ──
export type SubscriptionStatus = 'activa' | 'en_mora' | 'cancelada' | 'pausada';

export interface Subscription {
  id: string;
  company_id: string;
  cycle: string;
  status: SubscriptionStatus;
  pay_from_day: number;
  pay_to_day: number;
  autopay_enabled: boolean;
  autopay_authorized_at: string | null;
  wompi_payment_source_id: string | null;
  wompi_card_brand: string | null;
  wompi_card_last_four: string | null;
  // Campos de ciclo (migraciones 031/032)
  dias_gracia?: number;
  cutoff_day?: number;
  invoice_lead_days?: number;
  pay_offset_days?: number;
  reconnect_fee?: number;
  start_date?: string | null;
  is_courtesy?: boolean;   // empresa de cortesía: exenta de cobro (migración 037)
}

/** Suscripción de una empresa (la propia, o cualquiera si superadmin). */
export async function fetchSubscription(companyId: string): Promise<Subscription | null> {
  const { data, error } = await supabase
    .from('subscriptions')
    .select('*')
    .eq('company_id', companyId)
    .maybeSingle();
  if (error) throw error;
  return (data as Subscription) ?? null;
}

/** Cambia el estado de la suscripción (ej. cancelar) — admin/superadmin. */
export async function setSubscriptionStatus(companyId: string, status: SubscriptionStatus): Promise<void> {
  const { error } = await supabase.from('subscriptions').update({ status }).eq('company_id', companyId);
  if (error) throw error;
}

/** Activa/desactiva el autopago (sin tocar la tarjeta). */
export async function setAutopay(companyId: string, enabled: boolean): Promise<void> {
  const { error } = await supabase.from('subscriptions')
    .update({ autopay_enabled: enabled, autopay_authorized_at: enabled ? new Date().toISOString() : null })
    .eq('company_id', companyId);
  if (error) throw error;
}

/** Guarda una tarjeta (tokeniza en Wompi) y opcionalmente autoriza autopago. */
export async function savePaymentMethod(input: {
  companyId: string; email: string; autopay: boolean;
  card: { number: string; cvc: string; exp_month: string; exp_year: string; card_holder: string };
}): Promise<{ brand: string; last_four: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('No hay sesión activa.');
  const res = await fetch('/api/save-payment-method', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(input),
  });
  const raw = await res.text(); let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { /* no JSON */ }
  if (!res.ok) throw new Error(data?.error || raw || `Error ${res.status}.`);
  return { brand: data.brand, last_four: data.last_four };
}

/** Cobra un billing con la tarjeta guardada (admin "Pagar ahora" o superadmin). */
export async function chargeBilling(billingId: string, email: string): Promise<{ success: boolean; result: string; detail?: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('No hay sesión activa.');
  const res = await fetch('/api/charge-billing', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ billingId, email }),
  });
  const raw = await res.text(); let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { /* no JSON */ }
  if (!res.ok) throw new Error(data?.error || raw || `Error ${res.status}.`);
  return data as { success: boolean; result: string; detail?: string };
}

// ── Resumen y gestión de suscripción (superadmin) ──
export interface SubscriptionOverview {
  status: string;
  autopay: boolean;
  dias_gracia: number;
  last_payment: { period: string; total: number; paid_at: string } | null;
  next_period: string;
  next_amount_estimate: number;
}

export async function fetchSubscriptionOverview(companyId: string): Promise<SubscriptionOverview | null> {
  const { data, error } = await supabase.rpc('subscription_overview', { p_company: companyId });
  if (error) throw error;
  return (data as SubscriptionOverview) ?? null;
}

/** Fija los días de gracia (suspensión automática tras el corte). */
export async function setGraceDays(companyId: string, dias: number): Promise<void> {
  const { error } = await supabase.from('subscriptions').update({ dias_gracia: dias }).eq('company_id', companyId);
  if (error) throw error;
}

/** Garantiza que la empresa tenga una suscripción (la crea si falta). */
export async function ensureSubscription(companyId: string): Promise<void> {
  const { error } = await supabase.rpc('ensure_subscription', { p_company: companyId });
  if (error) throw error;
}

// ── Previsualización, aprobación y edición de cobros ──
// Estados: borrador (no emitido, no aprobado) → aprobado (visto bueno, espera
// el cron de las 8am) → emitido (visible para el cliente).
export interface BillingPreviewItem { id: string; desc: string; kind: string; amount: number }
export interface BillingPreviewRow {
  billing_id: string; company_id: string; company_name: string; total: number;
  emitted: boolean; approved: boolean; send_date: string | null; due_date: string | null;
  items: BillingPreviewItem[];
}

/** Previsualización de los cobros de un periodo (para la tabla editable). */
export async function fetchBillingPreview(period: string): Promise<BillingPreviewRow[]> {
  const { data, error } = await supabase.rpc('billing_preview', { p_period: period });
  if (error) throw error;
  return (data ?? []) as BillingPreviewRow[];
}

/** Aprobar / retractar un cobro (visto bueno). El envío real lo hace el cron 8am. */
export async function approveBilling(billingId: string, value: boolean): Promise<void> {
  const { error } = await supabase.rpc('approve_billing', { p_billing: billingId, p_value: value });
  if (error) throw error;
}

/** Agregar o editar una línea de un cobro (solo no emitido). */
export async function upsertBillingItem(input: {
  billingId: string; itemId?: string | null; desc: string; qty: number; unitPrice: number;
}): Promise<void> {
  const { error } = await supabase.rpc('upsert_billing_item', {
    p_billing: input.billingId, p_item: input.itemId ?? null,
    p_desc: input.desc, p_qty: input.qty, p_unit_price: input.unitPrice,
  });
  if (error) throw error;
}

/** Eliminar una línea de un cobro (solo no emitido). */
export async function deleteBillingItem(itemId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_billing_item', { p_item: itemId });
  if (error) throw error;
}

/** Descartar un cobro completo (solo si está en borrador / no emitido). */
export async function discardBilling(billingId: string): Promise<void> {
  const { error } = await supabase.rpc('discard_billing', { p_billing: billingId });
  if (error) throw error;
}

/** Respaldo: emite los aprobados vencidos + no aprobados vencidos (lo mismo que el cron). */
export async function autoEmitDueBillings(): Promise<number> {
  const { data, error } = await supabase.rpc('auto_emit_due_billings', {});
  if (error) return 0;
  return (data as number) ?? 0;
}

/** Marca/desmarca una empresa como "de cortesía" (exenta de cobro). */
export async function setCourtesy(companyId: string, value: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_courtesy', { p_company: companyId, p_value: value });
  if (error) throw error;
}

/** Simula el pago de un cobro (sin pasar por Wompi) — para pruebas. */
export async function simulatePayment(billingId: string): Promise<void> {
  const { error } = await supabase.rpc('simulate_payment', { p_billing: billingId });
  if (error) throw error;
}

/** Genera un cobro extra (afiliaciones, contratos…). independiente o sumado. */
export async function createExtraCharge(input: {
  companyId: string; description: string; amount: number;
  mode: 'independiente' | 'sumar'; period?: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('create_extra_charge', {
    p_company: input.companyId, p_description: input.description, p_amount: input.amount,
    p_mode: input.mode, p_period: input.period ?? null,
  });
  if (error) throw error;
  return data as string;
}

/** Exporta el historial de cobros de una empresa a CSV (para Excel/dashboard). */
export function billingsToCSV(billings: Billing[]): string {
  const header = ['Periodo', 'Total', 'Estado', 'Vence', 'Pagado', 'Nota'];
  const rows = billings.map((b) => [
    b.period, String(b.total), b.status, b.due_date ?? '', b.paid_at ?? '', (b.note ?? '').replace(/[\n,]/g, ' '),
  ]);
  return [header, ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
}
