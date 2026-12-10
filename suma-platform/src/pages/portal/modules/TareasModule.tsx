// ============================================================
// SUMA Platform — Módulo TAREAS (inspirado en el mockup del usuario)
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { ListChecks, Plus, RefreshCw, Edit2, Trash2, Check, AlertTriangle } from 'lucide-react';
import {
  Card, Button, Badge, Alert, Spinner, Field, SelectField, Modal, EmptyState, StatCard,
} from '@/components/ui';
import { useActiveCompanyId, useCanEdit } from '@/store/AppStore';
import {
  fetchTasks, fetchEmployeesForTasks, createTask, updateTask, deleteTask,
  PRIORITY_LABEL, STATUS_LABEL,
  type Task, type TaskInput, type TaskPriority, type TaskStatus,
} from '@/services/modules/tareas';
import TareasCalendario from './TareasCalendario';

const PRIORITY_VARIANT: Record<TaskPriority, 'red' | 'yellow' | 'green'> = { alta: 'red', media: 'yellow', baja: 'green' };
const STATUS_VARIANT: Record<TaskStatus, 'blue' | 'yellow' | 'green'> = { abierta: 'blue', en_espera: 'yellow', completada: 'green' };

type Filter = 'todas' | 'abierta' | 'completada' | 'alta';

const EMPTY: TaskInput = { title: '', description: '', employee_id: null, priority: 'media', status: 'abierta', tag: '', due_date: null, progress: 0 };

export default function TareasModule() {
  const companyId = useActiveCompanyId();
  const canEdit = useCanEdit();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [employees, setEmployees] = useState<{ id: string; full_name: string }[]>([]);
  const [filter, setFilter] = useState<Filter>('todas');
  const [view, setView] = useState<'lista' | 'calendario'>('lista');

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [form, setForm] = useState<TaskInput>({ ...EMPTY });
  const [deleting, setDeleting] = useState<Task | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [t, e] = await Promise.all([fetchTasks(), fetchEmployeesForTasks()]);
      setTasks(t); setEmployees(e);
    } catch (e: any) {
      setError(e?.message || 'No se pudieron cargar las tareas. ¿Aplicaste las migraciones 019 y 028 en Supabase?');
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => tasks.filter((t) => {
    if (filter === 'todas') return true;
    if (filter === 'alta') return t.priority === 'alta';
    return t.status === filter;
  }), [tasks, filter]);

  const stats = useMemo(() => ({
    abiertas: tasks.filter((t) => t.status === 'abierta').length,
    enEspera: tasks.filter((t) => t.status === 'en_espera').length,
    completadas: tasks.filter((t) => t.status === 'completada').length,
    urgentes: tasks.filter((t) => t.priority === 'alta' && t.status !== 'completada').length,
  }), [tasks]);

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  const openCreate = () => { setEditing(null); setForm({ ...EMPTY }); setShowForm(true); };
  const openEdit = (t: Task) => {
    setEditing(t);
    setForm({ title: t.title, description: t.description ?? '', employee_id: t.employee_id, priority: t.priority, status: t.status, tag: t.tag ?? '', due_date: t.due_date, progress: t.progress });
    setShowForm(true);
  };

  const save = async () => {
    if (!form.title?.trim()) { setError('El título es obligatorio.'); return; }
    if (!companyId) { setError('Selecciona una empresa activa.'); return; }
    setSaving(true); setError(null);
    try {
      if (editing) await updateTask(editing.id, form);
      else await createTask(companyId, form);
      setShowForm(false);
      await load();
    } catch (e: any) { setError(e?.message || 'No se pudo guardar la tarea.'); }
    finally { setSaving(false); }
  };

  const toggleDone = async (t: Task) => {
    try { await updateTask(t.id, { status: t.status === 'completada' ? 'abierta' : 'completada' }); await load(); }
    catch (e: any) { setError(e?.message); }
  };

  return (
    <div className="page-container">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <ListChecks className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Tareas</h1>
        </div>
        <div className="flex gap-2">
          {canEdit && view === 'lista' && <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>Nueva tarea</Button>}
          <Button variant="ghost" onClick={load} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
        </div>
      </div>

      {/* Toggle Lista / Calendario */}
      <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-ink-700 gap-1 mb-4">
        {([['lista', 'Lista'], ['calendario', 'Calendario']] as ['lista' | 'calendario', string][]).map(([k, label]) => (
          <button key={k} onClick={() => setView(k)}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
              view === k ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'
            }`}>{label}</button>
        ))}
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}

      {view === 'calendario' ? (
        <TareasCalendario companyId={companyId} employees={employees} canEdit={canEdit} />
      ) : (
      <>
      {/* ===== Vista Lista ===== */}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <StatCard title="Abiertas" value={stats.abiertas} icon={<ListChecks className="w-5 h-5" />} color="blue" />
        <StatCard title="En espera" value={stats.enEspera} icon={<AlertTriangle className="w-5 h-5" />} color="orange" />
        <StatCard title="Completadas" value={stats.completadas} icon={<Check className="w-5 h-5" />} color="green" />
        <StatCard title="Urgentes" value={stats.urgentes} icon={<AlertTriangle className="w-5 h-5" />} color="red" />
      </div>

      {/* Filtros */}
      <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-ink-700 gap-1 mb-4">
        {([['todas', 'Todas'], ['abierta', 'Abiertas'], ['completada', 'Completadas'], ['alta', 'Urgentes']] as [Filter, string][]).map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
              filter === k ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'
            }`}>{label}</button>
        ))}
      </div>

      <Card>
        {filtered.length === 0 ? (
          <EmptyState icon={<ListChecks className="w-12 h-12" />} title="Sin tareas en esta vista"
            description={canEdit ? 'Crea una tarea o cambia el filtro.' : 'No hay tareas aquí.'}
            action={canEdit ? <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>Crear tarea</Button> : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <table className="suma-table">
              <thead>
                <tr><th></th><th>Tarea</th><th>Etiqueta</th><th>Responsable</th><th>Prioridad</th><th>Estado</th><th>Progreso</th><th>Vence</th><th></th></tr>
              </thead>
              <tbody>
                {filtered.map((t) => {
                  const overdue = t.due_date && t.status !== 'completada' && new Date(t.due_date) < new Date(new Date().toDateString());
                  return (
                    <tr key={t.id}>
                      <td>
                        <button onClick={() => canEdit && toggleDone(t)} disabled={!canEdit}
                          className={`w-4 h-4 rounded border-2 flex items-center justify-center ${t.status === 'completada' ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-300 dark:border-ink-border'}`}>
                          {t.status === 'completada' && <Check className="w-3 h-3" />}
                        </button>
                      </td>
                      <td className={`font-medium ${t.status === 'completada' ? 'line-through text-gray-400' : 'text-gray-900 dark:text-white'}`}>{t.title}</td>
                      <td className="text-xs text-gray-500">{t.tag || '—'}</td>
                      <td className="text-sm">{t.employee_name || t.assignee_name || <span className="text-gray-400">Sin asignar</span>}</td>
                      <td><Badge variant={PRIORITY_VARIANT[t.priority]}>{PRIORITY_LABEL[t.priority]}</Badge></td>
                      <td><Badge variant={STATUS_VARIANT[t.status]}>{STATUS_LABEL[t.status]}</Badge></td>
                      <td>
                        <div className="w-20 h-1.5 bg-gray-100 dark:bg-ink-700 rounded-full overflow-hidden">
                          <div className="h-full bg-suma-500 rounded-full" style={{ width: `${t.progress}%` }} />
                        </div>
                      </td>
                      <td className={`text-xs ${overdue ? 'text-red-500 font-semibold' : 'text-gray-500'}`}>{t.due_date || '—'}</td>
                      <td>
                        {canEdit && (
                          <div className="flex items-center gap-1">
                            <button onClick={() => openEdit(t)} className="p-1.5 text-gray-400 hover:text-suma-600 rounded"><Edit2 className="w-4 h-4" /></button>
                            <button onClick={() => setDeleting(t)} className="p-1.5 text-gray-400 hover:text-red-600 rounded"><Trash2 className="w-4 h-4" /></button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      </>
      )}

      {/* Modal crear/editar */}
      <Modal isOpen={showForm} onClose={() => setShowForm(false)} title={editing ? 'Editar tarea' : 'Nueva tarea'} size="lg">
        <div className="p-6 space-y-4">
          {error && <Alert type="error">{error}</Alert>}
          <Field label="Título *" required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="¿Qué hay que hacer?" />
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Descripción</label>
            <textarea value={form.description ?? ''} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} rows={2}
              className="w-full px-3.5 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:border-suma-500 focus:ring-1 focus:ring-suma-500" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Responsable (empleado)" value={form.employee_id ?? ''} onChange={(e) => setForm((f) => ({ ...f, employee_id: e.target.value || null }))}>
              <option value="">(Sin asignar)</option>
              {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.full_name}</option>)}
            </SelectField>
            <Field label="Etiqueta / proyecto" value={form.tag ?? ''} onChange={(e) => setForm((f) => ({ ...f, tag: e.target.value }))} placeholder="Ej. Cocina, Mantenimiento" />
            <SelectField label="Prioridad" value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value as TaskPriority }))}>
              <option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option>
            </SelectField>
            <SelectField label="Estado" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as TaskStatus }))}>
              <option value="abierta">Abierta</option><option value="en_espera">En espera</option><option value="completada">Completada</option>
            </SelectField>
            <Field label="Fecha límite" type="date" value={form.due_date ?? ''} onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value || null }))} />
            <Field label="Progreso (%)" type="number" value={form.progress ?? 0} onChange={(e) => setForm((f) => ({ ...f, progress: Math.max(0, Math.min(100, Number(e.target.value))) }))} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowForm(false)}>Cancelar</Button>
            <Button onClick={save} loading={saving}>{editing ? 'Guardar' : 'Crear tarea'}</Button>
          </div>
        </div>
      </Modal>

      {/* Eliminar */}
      <Modal isOpen={!!deleting} onClose={() => setDeleting(null)} title="Eliminar tarea" size="sm">
        <div className="p-6 space-y-4">
          <p>¿Eliminar <strong>{deleting?.title}</strong>?</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(null)}>Cancelar</Button>
            <Button variant="danger" onClick={async () => { if (deleting) { await deleteTask(deleting.id); setDeleting(null); await load(); } }} leftIcon={<Trash2 className="w-4 h-4" />}>Eliminar</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
