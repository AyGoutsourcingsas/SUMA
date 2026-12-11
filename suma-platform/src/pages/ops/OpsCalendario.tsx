// ============================================================
// SUMA — Calendario de la Consola (reuniones con clientes y fechas)
// Vista mensual (lista de eventos del mes) + agendar. Al agendar, se puede
// reenviar la invitación al correo del superadmin (y del cliente) vía Resend.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Plus, Trash2, ChevronLeft, ChevronRight, Video, MapPin, Send } from 'lucide-react';
import { Card, Button, Badge, Alert, Spinner, Field, SelectField, Modal, EmptyState } from '@/components/ui';
import {
  fetchOpsEvents, createOpsEvent, deleteOpsEvent, type OpsEvent,
} from '@/services/ops';
import { fetchCompanies, type AdminCompany } from '@/services/admin';
import { sendEmail } from '@/services/email';
import { useAppStore } from '@/store/AppStore';

function monthRange(d: Date) {
  const from = new Date(d.getFullYear(), d.getMonth(), 1);
  const to = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59);
  return { from: from.toISOString(), to: to.toISOString(), label: d.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }) };
}

export default function OpsCalendario() {
  const { state } = useAppStore();
  const [cursor, setCursor] = useState(new Date());
  const [events, setEvents] = useState<OpsEvent[]>([]);
  const [companies, setCompanies] = useState<AdminCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const range = useMemo(() => monthRange(cursor), [cursor]);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [e, c] = await Promise.all([fetchOpsEvents(range.from, range.to), fetchCompanies().catch(() => [])]);
      setEvents(e); setCompanies(c);
    } catch (e: any) { setError(e?.message || 'No se pudo cargar el calendario. ¿Aplicaste la migración 034?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [range.from]);

  return (
    <div className="page-container">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <CalendarDays className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Calendario</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}><ChevronLeft className="w-4 h-4" /></Button>
          <span className="text-sm font-semibold capitalize min-w-[140px] text-center text-gray-900 dark:text-white">{range.label}</span>
          <Button variant="ghost" size="sm" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}><ChevronRight className="w-4 h-4" /></Button>
          <Button size="sm" onClick={() => setShowForm(true)} leftIcon={<Plus className="w-4 h-4" />}>Agendar</Button>
        </div>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}
      {info && <Alert type="success" className="mb-4">{info}</Alert>}

      {loading ? <div className="flex justify-center py-16"><Spinner /></div> : events.length === 0 ? (
        <Card><EmptyState icon={<CalendarDays className="w-12 h-12" />} title="Sin eventos este mes" description="Agenda una reunión o un recordatorio." action={<Button onClick={() => setShowForm(true)} leftIcon={<Plus className="w-4 h-4" />}>Agendar</Button>} /></Card>
      ) : (
        <div className="space-y-2">
          {events.map((e) => {
            const start = new Date(e.starts_at);
            return (
              <Card key={e.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="text-center w-12 flex-shrink-0">
                      <p className="text-xs text-gray-400 uppercase">{start.toLocaleDateString('es-CO', { month: 'short' })}</p>
                      <p className="text-xl font-heading font-extrabold text-gray-900 dark:text-white leading-none">{start.getDate()}</p>
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-gray-900 dark:text-white">{e.title}</h3>
                      <p className="text-xs text-gray-500">{start.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}</p>
                      {e.description && <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{e.description}</p>}
                      <div className="flex items-center gap-3 mt-2 flex-wrap text-xs">
                        {e.meeting_url && <a href={e.meeting_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-suma-600 hover:underline"><Video className="w-3.5 h-3.5" /> Entrar</a>}
                        {e.location && <span className="inline-flex items-center gap-1 text-gray-500"><MapPin className="w-3.5 h-3.5" /> {e.location}</span>}
                      </div>
                    </div>
                  </div>
                  <button onClick={async () => { await deleteOpsEvent(e.id); load(); }} className="p-1.5 text-gray-400 hover:text-red-600 rounded flex-shrink-0"><Trash2 className="w-4 h-4" /></button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {showForm && (
        <EventForm companies={companies} myEmail={state.user?.email ?? ''}
          onClose={() => setShowForm(false)}
          onSaved={(msg) => { setShowForm(false); setInfo(msg); load(); }}
          setError={setError} />
      )}
    </div>
  );
}

function EventForm({ companies, myEmail, onClose, onSaved, setError }: {
  companies: AdminCompany[]; myEmail: string; onClose: () => void; onSaved: (msg: string) => void; setError: (s: string | null) => void;
}) {
  const [title, setTitle] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('09:00');
  const [duration, setDuration] = useState(60);
  const [location, setLocation] = useState('');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [description, setDescription] = useState('');
  const [emailMe, setEmailMe] = useState(true);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!title.trim()) { setError('El título es obligatorio.'); return; }
    if (!date) { setError('Elige la fecha.'); return; }
    setSaving(true); setError(null);
    try {
      const starts = new Date(`${date}T${time || '09:00'}:00`);
      const ends = new Date(starts.getTime() + duration * 60000);
      await createOpsEvent({
        title: title.trim(), description: description.trim() || null, company_id: companyId || null,
        starts_at: starts.toISOString(), ends_at: ends.toISOString(),
        location: location.trim() || null, meeting_url: meetingUrl.trim() || null,
      });
      let msg = 'Evento agendado.';
      // Reenvío a mi correo (si lo pide y hay Resend).
      if (emailMe && myEmail) {
        const html = `<div style="font-family:system-ui,Arial,sans-serif;color:#111">
          <h2>Reunión agendada — SUMA</h2>
          <p><strong>${title}</strong></p>
          <p>Fecha: ${starts.toLocaleString('es-CO')}</p>
          ${location ? `<p>Lugar: ${location}</p>` : ''}
          ${meetingUrl ? `<p>Link: <a href="${meetingUrl}">${meetingUrl}</a></p>` : ''}
          ${description ? `<p>${description}</p>` : ''}</div>`;
        const r = await sendEmail({ to: myEmail, subject: `Agenda SUMA · ${title}`, html }).catch(() => ({ success: false }));
        msg = r.success ? 'Evento agendado y enviado a tu correo.' : 'Evento agendado (el correo requiere Resend configurado).';
      }
      onSaved(msg);
    } catch (e: any) { setError(e?.message); } finally { setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title="Agendar evento" size="lg">
      <div className="p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Título *" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej. Reunión con Melté" />
          <SelectField label="Empresa (opcional)" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="">(Ninguna)</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectField>
          <Field label="Fecha *" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Field label="Hora" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          <Field label="Duración (min)" type="number" value={duration} onChange={(e) => setDuration(Math.max(15, Number(e.target.value)))} />
          <Field label="Lugar" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Oficina / dirección" />
        </div>
        <Field label="Link de reunión (Teams / Meet / Zoom)" value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} placeholder="https://…" />
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Descripción</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2}
            className="w-full px-3.5 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100" />
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
          <input type="checkbox" checked={emailMe} onChange={(e) => setEmailMe(e.target.checked)} />
          <Send className="w-4 h-4 text-suma-600" /> Enviar la invitación a mi correo
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving} leftIcon={<Plus className="w-4 h-4" />}>Agendar</Button>
        </div>
      </div>
    </Modal>
  );
}
