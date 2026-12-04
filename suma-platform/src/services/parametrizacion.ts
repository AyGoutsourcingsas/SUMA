// ============================================================
// SUMA Platform — Copiar parametrización entre empresas
// Llama al RPC copy_company_config (migración 017), que corre en la
// base de forma transaccional y valida permisos (superadmin/admin).
// Copia CONFIGURACIÓN (unidades, grupos, parámetros, sedes), nunca datos.
// ============================================================
import { supabase } from './supabase';

export type ConfigPart = 'unidades' | 'grupos' | 'parametros' | 'sedes';

export const PART_LABELS: Record<ConfigPart, string> = {
  unidades: 'Unidades de medida',
  grupos: 'Grupos / categorías',
  parametros: 'Parámetros (margen, IVA, política…)',
  sedes: 'Sedes (estructura, sin stock)',
};

export interface CopyResult {
  [part: string]: { creados: number; actualizados: number };
}

export async function copyCompanyConfig(
  originId: string,
  destId: string,
  parts: ConfigPart[] = ['unidades', 'grupos', 'parametros', 'sedes'],
  reemplazar = false,
): Promise<CopyResult> {
  const { data, error } = await supabase.rpc('copy_company_config', {
    p_origin: originId,
    p_dest: destId,
    p_parts: parts,
    p_reemplazar: reemplazar,
  });
  if (error) throw error;
  return (data ?? {}) as CopyResult;
}
