// ============================================================
// SUMA — PQRS / Soporte (consola, estilo tickets IT/Salesforce)
// Lista de tickets + detalle con hilo de comentarios + cambio de estado.
// Al resolver, se puede enviar la respuesta al usuario por correo (Resend).
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { LifeBuoy, Plus, RefreshCw, Send, CheckCircle2, Clock, MessageSquare } from 'lucide-react';
import { Card, Button, Badge, Alert, Spinner, Field, SelectField, Modal, EmptyState } from '@/components/ui';
import {
  fetchTickets, createTicket, updateTicket, fetchComments, addComment,
  PQRS_TYPE_LABEL, PQRS_STATUS_LABEL,
  type PqrsTicket, type PqrsComment, type PqrsType, type PqrsStatus, type PqrsPriority,
} from '@/services/ops';
import { fetchCompanies, type AdminCompany } from '@/services/admin';
import { sendEmail } from '@/services/email';
import { isArchived } from '@/lib/archive';
import { Search } from 'lucide-react';

const STATUS_VARIANT: Record<PqrsStatus, 'blue' | 'yellow' | 'green' | 'gray'> = {
  abierto: 'blue', en_progreso: 'yellow', en_espera: 'yellow', resuelto: 'green', cerrado: 'gray',
};
const PRIORITY_VARIANT: Record<PqrsPriority, 'green' | 'yellow' | 'red'> = {
  baja: 'green', media: 'yellow', alta: 'red', critica: 'red',
};

export default function OpsPqrs() {
  const [tickets, setTickets] = useState<PqrsTicket[]>([]);
  const [companies, setCompanies] = useState<AdminCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [filter, setFilter] = useState<'activos' | 'todos' | 'finalizadas' | PqrsStatus>('activos');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<PqrsTicket | null>(null);
  const [showNew, setShowNew] = useState(false);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [t, c] = await Promise.all([fetchTickets(), fetchCompanies().catch(() => [])]);
      setTickets(t); setCompanies(c);
    } catch (e: any) { setError(e?.message || 'No se pudo cargar PQRS. ¿Aplicaste la migración 034?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tickets.filter((t) => {
      const archived = isArchived(t.resolved_at);
      // Vista "Finalizadas": SOLO los archivados (cerrados hace ≥5 días).
      if (filter === 'finalizadas') {
        if (!archived) return false;
      } else {
        // Las demás vistas ocultan los ya archivados (van al archivo).
        if (archived) return false;
        if (filter === 'activos') {
          if (!(t.status === 'abierto' || t.status === 'en_progreso' || t.status === 'en_espera')) return false;
        } else if (filter !== 'todos' && t.status !== filter) return false;
      }
      // Buscador: ticket, asunto, empresa, correo.
      if (q) {
        const hay = `${t.ticket_no} ${t.subject} ${t.company_name ?? ''} ${t.created_by_email ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tickets, filter, query]);

  if (loading) return <div className="page-container flex justify-center py-20"><Spinner size="lg" /></div>;

  return (
    <div className="page-container">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <LifeBuoy className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">PQRS / Soporte</h1>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setShowNew(true)} leftIcon={<Plus className="w-4 h-4" />}>Nuevo ticket</Button>
          <Button variant="ghost" onClick={load} leftIcon={<RefreshCw className="w-4 h-4" />}>Actualizar</Button>
        </div>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}
      {info && <Alert type="success" className="mb-4">{info}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-ink-700 gap-1 flex-wrap">
          {([['activos', 'Activos'], ['abierto', 'Abiertos'], ['en_progreso', 'En progreso'], ['resuelto', 'Resueltos'], ['todos', 'Todos'], ['finalizadas', 'Finalizadas']] as [any, string][]).map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors ${filter === k ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'}`}>{label}</button>
          ))}
        </div>
        <div className="relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar ticket, asunto, empresa…"
            className="pl-9 pr-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 w-64" />
        </div>
      </div>
      {filter === 'finalizadas' && (
        <p className="text-xs text-gray-400 mb-3">Tickets cerrados hace 5 días o más. Quedan aquí archivados para consulta.</p>
      )}

      <Card>
        {filtered.length === 0 ? (
          <EmptyState icon={<LifeBuoy className="w-12 h-12" />} title="Sin tickets en esta vista"
            description="Los PQRS de las empresas y los tuyos aparecen aquí." />
        ) : (
          <div className="overflow-x-auto">
            <table className="suma-table">
              <thead><tr><th>Ticket</th><th>Asunto</th><th>Empresa</th><th>Tipo</th><th>Prioridad</th><th>Estado</th><th>Creado</th></tr></thead>
              <tbody>
                {filtered.map((t) => (
                  <tr key={t.id} className="cursor-pointer" onClick={() => setSelected(t)}>
                    <td className="font-mono text-xs text-suma-600">{t.ticket_no}</td>
                    <td className="font-medium text-gray-900 dark:text-white">{t.subject}</td>
                    <td className="text-sm text-gray-500">{t.company_name ?? '—'}</td>
                    <td className="text-sm">{PQRS_TYPE_LABEL[t.type]}</td>
                    <td><Badge variant={PRIORITY_VARIANT[t.priority]}>{t.priority}</Badge></td>
                    <td><Badge variant={STATUS_VARIANT[t.status]}>{PQRS_STATUS_LABEL[t.status]}</Badge></td>
                    <td className="text-xs text-gray-400">{new Date(t.created_at).toLocaleDateString('es-CO')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {showNew && <NewTicketModal companies={companies} onClose={() => setShowNew(false)} onSaved={async () => { setShowNew(false); setInfo('Ticket creado.'); await load(); }} setError={setError} />}
      {selected && <TicketDetail ticket={selected} onClose={() => setSelected(null)} onChanged={load} setError={setError} setInfo={setInfo} />}
    </div>
  );
}

function NewTicketModal({ companies, onClose, onSaved, setError }: {
  companies: AdminCompany[]; onClose: () => void; onSaved: () => void; setError: (s: string | null) => void;
}) {
  const [companyId, setCompanyId] = useState('');
  const [type, setType] = useState<PqrsType>('soporte');
  const [priority, setPriority] = useState<PqrsPriority>('media');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!subject.trim()) { setError('El asunto es obligatorio.'); return; }
    setSaving(true); setError(null);
    try { await createTicket({ company_id: companyId || null, type, priority, subject: subject.trim(), description }); onSaved(); }
    catch (e: any) { setError(e?.message); } finally { setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title="Nuevo ticket PQRS" size="lg">
      <div className="p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField label="Empresa" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="">(General / sin empresa)</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectField>
          <SelectField label="Tipo" value={type} onChange={(e) => setType(e.target.value as PqrsType)}>
            {(Object.keys(PQRS_TYPE_LABEL) as PqrsType[]).map((t) => <option key={t} value={t}>{PQRS_TYPE_LABEL[t]}</option>)}
          </SelectField>
          <SelectField label="Prioridad" value={priority} onChange={(e) => setPriority(e.target.value as PqrsPriority)}>
            <option value="baja">Baja</option><option value="media">Media</option><option value="alta">Alta</option><option value="critica">Crítica</option>
          </SelectField>
          <Field label="Asunto *" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Resumen del caso" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Descripción</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3}
            className="w-full px-3.5 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:border-suma-500 focus:ring-1 focus:ring-suma-500" />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving} leftIcon={<Plus className="w-4 h-4" />}>Crear ticket</Button>
        </div>
      </div>
    </Modal>
  );
}

function TicketDetail({ ticket, onClose, onChanged, setError, setInfo }: {
  ticket: PqrsTicket; onClose: () => void; onChanged: () => void; setError: (s: string | null) => void; setInfo: (s: string | null) => void;
}) {
  const [comments, setComments] = useState<PqrsComment[]>([]);
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<PqrsStatus>(ticket.status);
  const [resolution, setResolution] = useState(ticket.resolution ?? '');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => { try { setComments(await fetchComments(ticket.id)); } catch { /* */ } };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [ticket.id]);

  const send = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try { await addComment(ticket.id, body.trim(), true); setBody(''); await load(); }
    catch (e: any) { setError(e?.message); } finally { setBusy(false); }
  };

  const saveStatus = async () => {
    setBusy(true); setError(null);
    try {
      await updateTicket(ticket.id, { status, resolution: resolution || null });
      // Al resolver, notificar al usuario por correo (si hay correo + Resend).
      if (status === 'resuelto' && notify && ticket.created_by_email) {
        const html = `<div style="font-family:system-ui,Arial,sans-serif;color:#111">
          <h2>Tu caso ${ticket.ticket_no} fue resuelto</h2>
          <p><strong>Asunto:</strong> ${ticket.subject}</p>
          <p><strong>Respuesta de SUMA:</strong></p><p>${(resolution || 'Caso resuelto.').replace(/\n/g, '<br>')}</p>
          <p style="color:#888;font-size:12px">Si necesitas algo más, responde a este correo o abre un nuevo ticket.</p></div>`;
        await sendEmail({ to: ticket.created_by_email, subject: `SUMA · Ticket ${ticket.ticket_no} resuelto`, html }).catch(() => undefined);
      }
      setInfo('Ticket actualizado.');
      onChanged();
    } catch (e: any) { setError(e?.message); } finally { setBusy(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title={`${ticket.ticket_no} · ${ticket.subject}`} size="2xl">
      <div className="p-6 space-y-4">
        <div className="flex flex-wrap gap-2 text-sm">
          <Badge variant={STATUS_VARIANT[ticket.status]}>{PQRS_STATUS_LABEL[ticket.status]}</Badge>
          <Badge variant={PRIORITY_VARIANT[ticket.priority]}>{ticket.priority}</Badge>
          <span className="text-gray-500">{PQRS_TYPE_LABEL[ticket.type]}</span>
          {ticket.company_name && <span className="text-gray-500">· {ticket.company_name}</span>}
          {ticket.created_by_email && <span className="text-gray-400">· {ticket.created_by_email}</span>}
        </div>
        {ticket.description && <p className="text-sm text-gray-700 dark:text-gray-300 bg-gray-50 dark:bg-ink-700 rounded-lg p-3">{ticket.description}</p>}

        {/* Hilo de comentarios */}
        <div>
          <p className="text-sm font-semibold text-gray-900 dark:text-white mb-2 flex items-center gap-1.5"><MessageSquare className="w-4 h-4" /> Conversación</p>
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {comments.length === 0 ? <p className="text-xs text-gray-400">Sin comentarios aún.</p> : comments.map((c) => (
              <div key={c.id} className={`rounded-lg p-2.5 text-sm ${c.is_staff ? 'bg-suma-50 dark:bg-suma-950 ml-6' : 'bg-gray-50 dark:bg-ink-700 mr-6'}`}>
                <p className="text-[11px] text-gray-400 mb-0.5">{c.is_staff ? 'SUMA' : (c.author_email ?? 'Usuario')} · {new Date(c.created_at).toLocaleString('es-CO')}</p>
                <p className="text-gray-800 dark:text-gray-200">{c.body}</p>
              </div>
            ))}
          </div>
          <div className="flex gap-2 mt-2">
            <input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Escribe una respuesta…"
              className="flex-1 px-3 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700" />
            <Button onClick={send} loading={busy} leftIcon={<Send className="w-4 h-4" />}>Responder</Button>
          </div>
        </div>

        {/* Gestión del estado */}
        <div className="border-t border-gray-100 dark:border-ink-border pt-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField label="Estado" value={status} onChange={(e) => setStatus(e.target.value as PqrsStatus)}>
              {(Object.keys(PQRS_STATUS_LABEL) as PqrsStatus[]).map((s) => <option key={s} value={s}>{PQRS_STATUS_LABEL[s]}</option>)}
            </SelectField>
          </div>
          {status === 'resuelto' && (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Comentario de resolución (le llega al usuario)</label>
                <textarea value={resolution} onChange={(e) => setResolution(e.target.value)} rows={2}
                  className="w-full px-3.5 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100" />
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
                Enviar la resolución al correo del usuario (requiere Resend)
              </label>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>Cerrar</Button>
            <Button onClick={saveStatus} loading={busy} leftIcon={status === 'resuelto' ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}>
              {status === 'resuelto' ? 'Resolver y guardar' : 'Guardar estado'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
