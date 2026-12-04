// ============================================================
// SUMA Platform — Servicio de Auditoría (bitácora de cambios)
// Lee la tabla audit_log (poblada por triggers en la base).
// La RLS ya limita a: mi empresa, o todo si soy superadmin.
// ============================================================
import { supabase } from './supabase';

export interface AuditEntry {
  id: number;
  company_id: string | null;
  table_name: string;
  record_id: string | null;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  actor_id: string | null;
  actor_email: string | null;
  changed_cols: string[] | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditFilter {
  table?: string;       // filtrar por tabla
  recordId?: string;    // filtrar por un registro concreto
  action?: 'INSERT' | 'UPDATE' | 'DELETE';
  limit?: number;       // por defecto 100
}

/** Nombres legibles de las tablas para mostrar en la UI. */
export const TABLE_LABELS: Record<string, string> = {
  companies: 'Empresa',
  company_users: 'Usuarios',
  item_groups: 'Grupos',
  suppliers: 'Proveedores',
  materials: 'Insumos',
  units: 'Unidades',
  recipes: 'Recetas',
  recipe_ingredients: 'Ingredientes de receta',
  products: 'Productos',
  purchases: 'Compras',
  depreciations: 'Depreciación',
  locations: 'Sedes',
  sales: 'Ventas',
  company_parameters: 'Parámetros',
};

export const ACTION_LABELS: Record<string, string> = {
  INSERT: 'Creó',
  UPDATE: 'Modificó',
  DELETE: 'Eliminó',
};

export async function fetchAuditLog(filter: AuditFilter = {}): Promise<AuditEntry[]> {
  let q = supabase
    .from('audit_log')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(filter.limit ?? 100);

  if (filter.table) q = q.eq('table_name', filter.table);
  if (filter.recordId) q = q.eq('record_id', filter.recordId);
  if (filter.action) q = q.eq('action', filter.action);

  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as AuditEntry[];
}

/** Devuelve un resumen legible de qué cambió en una entrada UPDATE. */
export function describeChange(entry: AuditEntry): string {
  if (entry.action === 'INSERT') return 'Registro creado';
  if (entry.action === 'DELETE') return 'Registro eliminado';
  const cols = (entry.changed_cols ?? []).filter((c) => c !== 'updated_at');
  if (cols.length === 0) return 'Cambio menor';
  return `Cambió: ${cols.join(', ')}`;
}
