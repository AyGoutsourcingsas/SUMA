// ============================================================
// SUMA — Solicitudes de RRHH (consola de ops)
// El superadmin ve TODAS las solicitudes de RRHH que envían las empresas y
// gestiona el checklist del proceso (ej. Proceso de entrevista) SIN entrar al
// portal de la empresa. La empresa solo ve el avance desde su lado.
// Filtro Activas/Finalizadas + buscador. Al cerrar un paso, avisa al cliente.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { Users, RefreshCw, ListChecks, Search, Check, Building2 } from 'lucide-react';
import { Card, Button, Badge, Alert, Spinner, Modal, EmptyState } from '@/components/ui';
import { fetchAllHrRequests, type OpsHrRequest } from '@/services/admin';
import { fetchRequestTasks, setRequestTaskStatus, REQUEST_TYPE_LABEL, type HrRequestTask, type HrTaskStatus } from '@/services/modules/rrhh';
import { sendEmail } from '@/services/email';
import { supabase } from '@/services/supabase';
import { isArchived, type ArchiveView } from '@/lib/archive';

const STATUS_VARIANT: Record<string, 'yellow' | 'blue' | 'green' | 'red' | 'gray'> = {
  pendiente: 'yellow', en_tramite: 'blue', aprobada: 'green', rechazada: 'red', tramitada: 'gray', finalizada: 'green',
};

export default function OpsRrhh() {
  const [requests, setRequests] = useState<OpsHrRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [view, setView] = useState<ArchiveView>('activas');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<OpsHrRequest | null>(null);

  const load = async () => {
    setLoading(true); setError(null);
    try { setRequests(await fetchAllHrRequests()); }
    catch (e: any) { setError(e?.message || 'No se pudo cargar. ¿Aplicaste las migraciones 038+?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return requests.filter((r) => {
      const archived = isArchived(r.closed_at);
      if (view === 'finalizadas' ? !archived : archived) return false;
      if (q) {
        const hay = `${r.request_no ?? ''} ${REQUEST_TYPE_LABEL[r.type as keyof typeof REQUEST_TYPE_LABEL] ?? r.type} ${r.company_name ?? ''} ${r.employee_name ?? ''} ${r.concept_name ?? ''} ${r.detail ?? ''} ${r.profile_desc ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, view, query]);

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  return (
    <div className="page-container">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Users className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Solicitudes de RRHH</h1>
        </div>
        <Button variant="ghost" onClick={load} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}
      {info && <Alert type="success" className="mb-4">{info}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-ink-700 gap-1">
          {(['activas', 'finalizadas'] as ArchiveView[]).map((v) => (
            <button key={v} onClick={() => setView(v)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors ${view === v ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'}`}>
              {v === 'activas' ? 'Activas' : 'Finalizadas'}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar empresa, tipo, proceso…"
            className="pl-9 pr-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 w-64" />
        </div>
      </div>
      {view === 'finalizadas' && <p className="text-xs text-gray-400 mb-3">Solicitudes cerradas hace 5 días o más, archivadas para consulta.</p>}

      <Card>
        {visible.length === 0 ? (
          <EmptyState icon={<Users className="w-12 h-12" />} title="Sin solicitudes en esta vista"
            description="Aquí llegan las solicitudes de RRHH que envían las empresas desde su portal." />
        ) : (
          <div className="overflow-x-auto">
            <table className="suma-table">
              <thead><tr><th>Código</th><th>Empresa</th><th>Tipo</th><th>Proceso</th><th>Empleado</th><th>Estado</th><th>Creada</th><th></th></tr></thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs text-suma-600">{r.request_no ?? '—'}</td>
                    <td className="font-semibold text-gray-900 dark:text-white"><span className="inline-flex items-center gap-1.5"><Building2 className="w-3.5 h-3.5 text-gray-400" />{r.company_name ?? '—'}</span></td>
                    <td className="text-sm">{REQUEST_TYPE_LABEL[r.type as keyof typeof REQUEST_TYPE_LABEL] ?? r.type}</td>
                    <td className="text-sm text-gray-500">{r.concept_name ?? '—'}</td>
                    <td className="text-sm text-gray-500">{r.employee_name ?? '—'}</td>
                    <td><Badge variant={STATUS_VARIANT[r.status] ?? 'gray'}>{r.status}</Badge></td>
                    <td className="text-xs text-gray-400">{new Date(r.created_at).toLocaleDateString('es-CO')}</td>
                    <td>
                      {r.concept_id && (
                        <Button size="xs" variant="secondary" onClick={() => setDetail(r)} leftIcon={<ListChecks className="w-3.5 h-3.5" />}>Ver proceso</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {detail && (
        <ProcessModal request={detail} onClose={() => setDetail(null)} onChanged={load} setInfo={setInfo} />
      )}
    </div>
  );
}

// Checklist del proceso de una solicitud — ejecutable por ops.
// Al cerrar un paso con notify_client, avisa a la empresa por correo.
function ProcessModal({ request, onClose, onChanged, setInfo }: {
  request: OpsHrRequest; onClose: () => void; onChanged: () => void; setInfo: (s: string | null) => void;
}) {
  const [tasks, setTasks] = useState<HrRequestTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true); setErr(null);
    try { setTasks(await fetchRequestTasks(request.id)); }
    catch (e: any) { setErr(e?.message || 'No se pudieron cargar las tareas.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [request.id]);

  const done = tasks.filter((t) => t.status === 'hecha').length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

  const clientEmail = async (): Promise<string | null> => {
    const { data } = await supabase
      .from('company_users').select('email')
      .eq('company_id', request.company_id).in('role', ['admin', 'owner']).limit(1).maybeSingle();
    return (data as any)?.email ?? null;
  };

  const setStatus = async (t: HrRequestTask, status: HrTaskStatus) => {
    setBusy(t.id); setErr(null);
    try {
      const res = await setRequestTaskStatus(t.id, status);
      if (status === 'hecha' && t.notify_client) {
        const to = await clientEmail();
        if (to) {
          await sendEmail({
            to, subject: `SUMA · Avance de tu solicitud: ${t.title}`,
            html: `<p>Hola,</p><p>Tu solicitud de RRHH avanzó: completamos el paso <strong>${t.title}</strong>.</p>
                   <p>Progreso: ${res.done} de ${res.total} pasos.</p><p>Gracias por confiar en SUMA.</p>`,
          }).catch(() => undefined);
        }
      }
      if (res.done === res.total && res.total > 0) setInfo('¡Proceso completado! La solicitud quedó finalizada.');
      await load(); onChanged();
    } catch (e: any) { setErr(e?.message || 'No se pudo actualizar la tarea.'); }
    finally { setBusy(null); }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Proceso · ${request.company_name ?? ''}`} size="lg">
      <div className="p-6 space-y-4">
        {err && <Alert type="error">{err}</Alert>}
        <div className="text-sm text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-ink-700 rounded-lg p-3 space-y-1">
          <p><span className="font-mono text-suma-600">{request.request_no ?? ''}</span> · {request.concept_name ?? ''}{request.qty && request.qty > 1 ? ` · ${request.qty} personas` : ''}</p>
          {request.pay_mode && <p className="text-xs text-gray-400">Pago: {request.pay_mode === 'inmediato' ? 'inmediato' : 'a la siguiente factura'}{request.unit_price ? ` · ${(request.unit_price * (request.qty ?? 1)).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })}` : ''}</p>}
          {request.profile_desc && <p className="text-xs"><span className="font-semibold">Perfil solicitado:</span> {request.profile_desc}</p>}
        </div>
        <div>
          <div className="flex justify-between text-xs text-gray-500 mb-1">
            <span>Progreso del proceso</span><span>{done} / {tasks.length} ({pct}%)</span>
          </div>
          <div className="h-2 bg-gray-100 dark:bg-ink-700 rounded-full overflow-hidden">
            <div className="h-full bg-suma-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {loading ? <div className="flex justify-center py-8"><Spinner /></div> : (
          <div className="divide-y divide-gray-100 dark:divide-ink-border">
            {tasks.length === 0 ? (
              <p className="text-sm text-gray-500 py-4">Esta solicitud no tiene pasos de proceso.</p>
            ) : tasks.map((t) => (
              <div key={t.id} className="flex items-start justify-between gap-3 py-3">
                <div className="flex items-start gap-3 min-w-0">
                  <button disabled={busy === t.id}
                    onClick={() => setStatus(t, t.status === 'hecha' ? 'pendiente' : 'hecha')}
                    className={`mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 ${t.status === 'hecha' ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-300 dark:border-ink-border'}`}>
                    {t.status === 'hecha' && <Check className="w-3.5 h-3.5" />}
                  </button>
                  <div className="min-w-0">
                    <p className={`text-sm font-medium ${t.status === 'hecha' ? 'line-through text-gray-400' : 'text-gray-900 dark:text-white'}`}>{t.position}. {t.title}</p>
                    {t.description && <p className="text-xs text-gray-400">{t.description}</p>}
                    {t.done_at && <p className="text-[11px] text-emerald-600">Completado {new Date(t.done_at).toLocaleDateString('es-CO')}</p>}
                  </div>
                </div>
                {t.notify_client && <Badge variant="blue">avisa al cliente</Badge>}
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-end"><Button variant="secondary" onClick={onClose}>Cerrar</Button></div>
      </div>
    </Modal>
  );
}
