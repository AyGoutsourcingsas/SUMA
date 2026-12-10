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
  if (status === 'pagado') patch.paid_at = new Date().toISOString();
  const { error } = await supabase.from('billings').update(patch).eq('id', id);
  if (error) throw error;
}
