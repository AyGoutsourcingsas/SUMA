// ============================================================
// SUMA Platform — Servicio del módulo Tareas
// ============================================================
import { supabase } from '@/services/supabase';

export type TaskPriority = 'alta' | 'media' | 'baja';
export type TaskStatus = 'abierta' | 'en_espera' | 'completada';

export const PRIORITY_LABEL: Record<TaskPriority, string> = { alta: 'Alta', media: 'Media', baja: 'Baja' };
export const STATUS_LABEL: Record<TaskStatus, string> = { abierta: 'Abierta', en_espera: 'En espera', completada: 'Completada' };

export interface Task {
  id: string;
  company_id: string;
  title: string;
  description: string | null;
  assignee_id: string | null;
  employee_id: string | null;
  employee_name?: string;
  assignee_name?: string;
  priority: TaskPriority;
  status: TaskStatus;
  tag: string | null;
  due_date: string | null;
  progress: number;
  created_at: string;
  completed_at: string | null;
}

export interface TaskInput {
  title: string;
  description?: string | null;
  assignee_id?: string | null;
  employee_id?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  tag?: string | null;
  due_date?: string | null;
  progress?: number;
}

export async function fetchTasks(): Promise<Task[]> {
  const { data, error } = await supabase
    .from('tasks')
    .select('*, company_users:assignee_id(name), employees:employee_id(full_name)')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((t: any) => ({
    ...t,
    assignee_name: t.company_users?.name ?? null,
    employee_name: t.employees?.full_name ?? null,
  })) as Task[];
}

/** Usuarios de la empresa (para asignar; compat). */
export async function fetchCompanyUsers(companyId: string): Promise<{ auth_id: string; name: string }[]> {
  const { data, error } = await supabase
    .from('company_users')
    .select('auth_id, name')
    .eq('company_id', companyId)
    .order('name');
  if (error) throw error;
  return (data ?? []) as { auth_id: string; name: string }[];
}

/** Empleados de la empresa (para asignar tareas por persona). */
export async function fetchEmployeesForTasks(): Promise<{ id: string; full_name: string }[]> {
  const { data, error } = await supabase
    .from('employees')
    .select('id, full_name')
    .eq('status', 'activo')
    .order('full_name');
  if (error) throw error;
  return (data ?? []) as { id: string; full_name: string }[];
}

export async function createTask(companyId: string, input: TaskInput): Promise<void> {
  const { error } = await supabase.from('tasks').insert({ company_id: companyId, ...input });
  if (error) throw error;
}

export async function updateTask(id: string, patch: Partial<TaskInput>): Promise<void> {
  const payload: Record<string, unknown> = { ...patch };
  if (patch.status === 'completada') { payload.completed_at = new Date().toISOString(); payload.progress = 100; }
  const { error } = await supabase.from('tasks').update(payload).eq('id', id);
  if (error) throw error;
}

export async function deleteTask(id: string): Promise<void> {
  const { error } = await supabase.from('tasks').delete().eq('id', id);
  if (error) throw error;
}
