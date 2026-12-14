// ============================================================
// SUMA — Mis Tareas (consola)
// Tareas del superadmin: manuales, automáticas (ej. actualizar SMLV), y las
// que vienen de PQRS abiertos y solicitudes de RRHH pendientes (agregadas
// como "entradas" para tener todo en un solo lugar).
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ListChecks, Plus, RefreshCw, Check, LifeBuoy, Users, ArrowRight, Search } from 'lucide-react';
import { Card, Button, Badge, Alert, Spinner, Field, SelectField, Modal, EmptyState, StatCard } from '@/components/ui';
import {
  fetchOpsTasks, createOpsTask, updateOpsTask, fetchTickets,
  type OpsTask, type OpsTaskStatus, type PqrsPriority,
} from '@/services/ops';
import { supabase } from '@/services/supabase';
import { isArchived, type ArchiveView } from '@/lib/archive';

interface UnifiedItem {
  id: string; kind: 'tarea' | 'pqrs' | 'rrhh'; title: string; detail?: string;
  status: string; priority?: string; due?: string | null; link?: string;
}

export default function OpsTareas() {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<OpsTask[]>([]);
  const [pqrsCount, setPqrsCount] = useState(0);
  const [rrhhItems, setRrhhItems] = useState<UnifiedItem[]>([]);
  const [pqrsItems, setPqrsItems] = useState<UnifiedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [view, setView] = useState<ArchiveView>('activas');
  const [query, setQuery] = useState('');

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [t, tickets] = await Promise.all([fetchOpsTasks(), fetchTickets().catch(() => [])]);
      setTasks(t);
      const openTickets = tickets.filter((x) => x.status === 'abierto' || x.status === 'en_progreso' || x.status === 'en_espera');
      setPqrsCount(openTickets.length);
      setPqrsItems(openTickets.map((x) => ({ id: x.id, kind: 'pqrs', title: `${x.ticket_no} · ${x.subject}`, detail: x.company_name ?? '', status: x.status, priority: x.priority, link: '/ops/pqrs' })));
      // Solicitudes RRHH pendientes (de todas las empresas) — vista de lectura.
      const { data } = await supabase
        .from('hr_requests')
        .select('id, type, status, companies(name), employees:employee_id(full_name)')
        .eq('status', 'pendiente')
        .order('created_at', { ascending: false });
      setRrhhItems((data ?? []).map((r: any) => ({
        id: r.id, kind: 'rrhh', title: `${(r.type || '').replace(/_/g, ' ')}`,
        detail: `${r.companies?.name ?? ''} · ${r.employees?.full_name ?? ''}`, status: r.status, link: undefined,
      })));
    } catch (e: any) { setError(e?.message || 'No se pudo cargar. ¿Aplicaste la migración 034?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const stats = useMemo(() => ({
    pendientes: tasks.filter((t) => t.status !== 'hecha').length,
    pqrs: pqrsCount,
    rrhh: rrhhItems.length,
  }), [tasks, pqrsCount, rrhhItems]);

  // Tareas visibles según la vista (activas / finalizadas-archivo) y el buscador.
  const visibleTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((t) => {
      const archived = isArchived(t.closed_at);
      if (view === 'finalizadas' ? !archived : archived) return false;
      if (q && !`${t.task_no ?? ''} ${t.title} ${t.detail ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tasks, view, query]);

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  const toggle = async (t: OpsTask) => {
    const next: OpsTaskStatus = t.status === 'hecha' ? 'pendiente' : 'hecha';
    try { await updateOpsTask(t.id, { status: next }); await load(); } catch (e: any) { setError(e?.message); }
  };

  return (
    <div className="page-container">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <ListChecks className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Mis tareas</h1>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setShowNew(true)} leftIcon={<Plus className="w-4 h-4" />}>Nueva tarea</Button>
          <Button variant="ghost" onClick={load} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
        </div>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}

      <div className="grid grid-cols-3 gap-4 mb-6">
        <StatCard title="Tareas pendientes" value={stats.pendientes} icon={<ListChecks className="w-5 h-5" />} color="blue" />
        <StatCard title="PQRS por atender" value={stats.pqrs} icon={<LifeBuoy className="w-5 h-5" />} color="orange" />
        <StatCard title="Solicitudes RRHH" value={stats.rrhh} icon={<Users className="w-5 h-5" />} color="purple" />
      </div>

      {/* Mis tareas propias */}
      <Card className="mb-6">
        <div className="px-4 py-3 border-b border-gray-100 dark:border-ink-border flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold text-gray-900 dark:text-white">Tareas</h3>
          <div className="flex items-center gap-2">
            <div className="inline-flex p-1 rounded-lg bg-gray-100 dark:bg-ink-700 gap-1">
              {(['activas', 'finalizadas'] as ArchiveView[]).map((v) => (
                <button key={v} onClick={() => setView(v)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${view === v ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'}`}>
                  {v === 'activas' ? 'Activas' : 'Finalizadas'}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar TAR-0001 o texto…"
                className="pl-8 pr-3 py-1.5 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 w-52" />
            </div>
          </div>
        </div>
        {view === 'finalizadas' && (
          <p className="text-xs text-gray-400 px-4 pt-2">Tareas completadas hace 5 días o más, archivadas para consulta.</p>
        )}
        {visibleTasks.length === 0 ? (
          <EmptyState icon={<ListChecks className="w-10 h-10" />} title={view === 'finalizadas' ? 'Sin tareas archivadas' : 'Sin tareas'} description={view === 'finalizadas' ? 'Aquí quedan las tareas completadas hace más de 5 días.' : 'Crea una tarea o espera las automáticas.'} />
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-ink-border">
            {visibleTasks.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  <button onClick={() => toggle(t)} className={`w-4 h-4 rounded border-2 flex items-center justify-center ${t.status === 'hecha' ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-300 dark:border-ink-border'}`}>
                    {t.status === 'hecha' && <Check className="w-3 h-3" />}
                  </button>
                  <div className="min-w-0">
                    <p className={`text-sm font-medium ${t.status === 'hecha' ? 'line-through text-gray-400' : 'text-gray-900 dark:text-white'}`}>
                      {t.task_no && <span className="font-mono text-xs text-suma-600 mr-1.5">{t.task_no}</span>}
                      {t.title}
                    </p>
                    {t.detail && <p className="text-xs text-gray-400">{t.detail}</p>}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {t.source && t.source !== 'manual' && <Badge variant="gray">{t.source}</Badge>}
                  {t.due_date && <span className="text-xs text-gray-400">{t.due_date}</span>}
                  {t.action_url && (
                    <Button size="xs" variant="secondary" onClick={() => navigate(t.action_url!)}
                      rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>Ir</Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Bandeja: PQRS y RRHH que requieren mi atención */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <div className="px-4 py-3 border-b border-gray-100 dark:border-ink-border flex items-center gap-2"><LifeBuoy className="w-4 h-4 text-suma-600" /><h3 className="font-semibold text-gray-900 dark:text-white">PQRS por atender</h3></div>
          <div className="divide-y divide-gray-100 dark:divide-ink-border">
            {pqrsItems.length === 0 ? <p className="text-sm text-gray-500 p-4">Nada pendiente. 🎉</p> : pqrsItems.map((i) => (
              <a key={i.id} href={i.link} className="block px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-white/5">
                <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{i.title}</p>
                <p className="text-xs text-gray-400">{i.detail}</p>
              </a>
            ))}
          </div>
        </Card>
        <Card>
          <div className="px-4 py-3 border-b border-gray-100 dark:border-ink-border flex items-center gap-2"><Users className="w-4 h-4 text-suma-600" /><h3 className="font-semibold text-gray-900 dark:text-white">Solicitudes de RRHH</h3></div>
          <div className="divide-y divide-gray-100 dark:divide-ink-border">
            {rrhhItems.length === 0 ? <p className="text-sm text-gray-500 p-4">Nada pendiente.</p> : rrhhItems.map((i) => (
              <div key={i.id} className="px-4 py-2.5">
                <p className="text-sm font-medium text-gray-900 dark:text-white capitalize truncate">{i.title}</p>
                <p className="text-xs text-gray-400">{i.detail}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {showNew && <NewTaskModal onClose={() => setShowNew(false)} onSaved={async () => { setShowNew(false); await load(); }} setError={setError} />}
    </div>
  );
}

function NewTaskModal({ onClose, onSaved, setError }: { onClose: () => void; onSaved: () => void; setError: (s: string | null) => void }) {
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [priority, setPriority] = useState<PqrsPriority>('media');
  const [due, setDue] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!title.trim()) { setError('El título es obligatorio.'); return; }
    setSaving(true); setError(null);
    try { await createOpsTask({ title: title.trim(), detail, priority, due_date: due || null }); onSaved(); }
    catch (e: any) { setError(e?.message); } finally { setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title="Nueva tarea" size="md">
      <div className="p-6 space-y-4">
        <Field label="Título *" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="¿Qué hay que hacer?" />
        <Field label="Detalle" value={detail} onChange={(e) => setDetail(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <SelectField label="Prioridad" value={priority} onChange={(e) => setPriority(e.target.value as PqrsPriority)}>
            <option value="baja">Baja</option><option value="media">Media</option><option value="alta">Alta</option><option value="critica">Crítica</option>
          </SelectField>
          <Field label="Fecha límite" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving}>Crear</Button>
        </div>
      </div>
    </Modal>
  );
}
