// ============================================================
// SUMA Platform — Calendario de Tareas (reuniones y entregas)
// Vista mensual simple + lista de eventos. Permite agendar reuniones
// con invitados (empleados), link de sala (Teams/Meet) o sitio presencial.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Plus, Trash2, Video, MapPin, Users as UsersIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { Card, Button, Badge, Alert, Spinner, Field, SelectField, Modal, EmptyState } from '@/components/ui';
import {
  fetchEvents, createEvent, deleteEvent, EVENT_TYPE_LABEL,
  type CalendarEvent, type CalendarEventType,
} from '@/services/modules/calendario';

const TYPE_VARIANT: Record<CalendarEventType, 'blue' | 'green' | 'yellow' | 'gray'> = {
  reunion: 'blue', entrega: 'green', recordatorio: 'yellow', otro: 'gray',
};

function monthRange(d: Date): { from: string; to: string; label: string } {
  const from = new Date(d.getFullYear(), d.getMonth(), 1);
  const to = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59);
  const label = d.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
  return { from: from.toISOString(), to: to.toISOString(), label };
}

export default function TareasCalendario({
  companyId, employees, canEdit,
}: {
  companyId: string;
  employees: { id: string; full_name: string }[];
  canEdit: boolean;
}) {
  const [cursor, setCursor] = useState(new Date());
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const range = useMemo(() => monthRange(cursor), [cursor]);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      setEvents(await fetchEvents(range.from, range.to));
    } catch (e: any) {
      setError(e?.message || 'No se pudo cargar el calendario. ¿Aplicaste la migración 028?');
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [range.from]);

  const prevMonth = () => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1));
  const nextMonth = () => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1));

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={prevMonth}><ChevronLeft className="w-4 h-4" /></Button>
          <span className="text-sm font-semibold text-gray-900 dark:text-white capitalize min-w-[140px] text-center">{range.label}</span>
          <Button variant="ghost" size="sm" onClick={nextMonth}><ChevronRight className="w-4 h-4" /></Button>
        </div>
        {canEdit && <Button size="sm" onClick={() => setShowForm(true)} leftIcon={<Plus className="w-4 h-4" />}>Agendar</Button>}
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}

      {loading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : events.length === 0 ? (
        <Card>
          <EmptyState icon={<CalendarDays className="w-12 h-12" />} title="Sin eventos este mes"
            description={canEdit ? 'Agenda una reunión o una entrega de tarea.' : 'No hay eventos programados.'}
            action={canEdit ? <Button onClick={() => setShowForm(true)} leftIcon={<Plus className="w-4 h-4" />}>Agendar</Button> : undefined} />
        </Card>
      ) : (
        <div className="space-y-2">
          {events.map((e) => {
            const start = new Date(e.starts_at);
            return (
              <Card key={e.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="text-center flex-shrink-0 w-12">
                      <p className="text-xs text-gray-400 uppercase">{start.toLocaleDateString('es-CO', { month: 'short' })}</p>
                      <p className="text-xl font-heading font-extrabold text-gray-900 dark:text-white leading-none">{start.getDate()}</p>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold text-gray-900 dark:text-white truncate">{e.title}</h3>
                        <Badge variant={TYPE_VARIANT[e.type]}>{EVENT_TYPE_LABEL[e.type]}</Badge>
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {e.all_day ? 'Todo el día' : start.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}
                        {e.ends_at && !e.all_day ? ` – ${new Date(e.ends_at).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}` : ''}
                      </p>
                      {e.description && <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{e.description}</p>}
                      <div className="flex items-center gap-3 mt-2 flex-wrap text-xs">
                        {e.meeting_url && (
                          <a href={e.meeting_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-suma-600 hover:underline">
                            <Video className="w-3.5 h-3.5" /> Entrar a la reunión
                          </a>
                        )}
                        {e.location && <span className="inline-flex items-center gap-1 text-gray-500"><MapPin className="w-3.5 h-3.5" /> {e.location}</span>}
                        {e.guests && e.guests.length > 0 && (
                          <span className="inline-flex items-center gap-1 text-gray-500">
                            <UsersIcon className="w-3.5 h-3.5" /> {e.guests.map((g) => g.employee_name).filter(Boolean).join(', ') || `${e.guests.length} invitados`}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {canEdit && (
                    <button onClick={async () => { await deleteEvent(e.id); await load(); }}
                      className="p-1.5 text-gray-400 hover:text-red-600 rounded flex-shrink-0" title="Eliminar evento">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {showForm && (
        <EventForm
          companyId={companyId} employees={employees}
          onClose={() => setShowForm(false)}
          onSaved={async () => { setShowForm(false); await load(); }}
        />
      )}
    </div>
  );
}

function EventForm({
  companyId, employees, onClose, onSaved,
}: {
  companyId: string;
  employees: { id: string; full_name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<CalendarEventType>('reunion');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('09:00');
  const [duration, setDuration] = useState(60);
  const [location, setLocation] = useState('');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [guests, setGuests] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const toggleGuest = (id: string) =>
    setGuests((g) => (g.includes(id) ? g.filter((x) => x !== id) : [...g, id]));

  const save = async () => {
    if (!companyId) { setErr('No hay empresa activa.'); return; }
    if (!title.trim()) { setErr('El título es obligatorio.'); return; }
    if (!date) { setErr('Elige la fecha.'); return; }
    setSaving(true); setErr(null);
    try {
      const startsAt = new Date(`${date}T${time || '09:00'}:00`);
      const endsAt = new Date(startsAt.getTime() + duration * 60000);
      await createEvent(companyId, {
        type, title: title.trim(), description: description.trim() || null,
        starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(),
        location: location.trim() || null, meeting_url: meetingUrl.trim() || null,
        guest_employee_ids: guests,
      });
      onSaved();
    } catch (e: any) { setErr(e?.message || 'No se pudo agendar.'); } finally { setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title="Agendar evento" size="lg">
      <div className="p-6 space-y-4">
        {err && <Alert type="error">{err}</Alert>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField label="Tipo" value={type} onChange={(e) => setType(e.target.value as CalendarEventType)}>
            <option value="reunion">Reunión</option>
            <option value="entrega">Entrega de tarea</option>
            <option value="recordatorio">Recordatorio</option>
            <option value="otro">Otro</option>
          </SelectField>
          <Field label="Título *" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej. Reunión de equipo" />
          <Field label="Fecha *" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          <Field label="Hora" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          <Field label="Duración (min)" type="number" value={duration} onChange={(e) => setDuration(Math.max(15, Number(e.target.value)))} />
          <Field label="Sala / lugar" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Oficina, Sala 2, dirección…" />
        </div>
        <Field label="Link de reunión (Teams / Google Meet / Zoom)" value={meetingUrl}
          onChange={(e) => setMeetingUrl(e.target.value)} placeholder="https://meet.google.com/…" />
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Descripción</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2}
            className="w-full px-3.5 py-2 rounded-lg border border-gray-300 dark:border-ink-border text-sm bg-white dark:bg-ink-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:border-suma-500 focus:ring-1 focus:ring-suma-500" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Invitados (empleados)</label>
          {employees.length === 0 ? (
            <p className="text-xs text-gray-400">No hay empleados. Créalos en RRHH para invitarlos.</p>
          ) : (
            <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto p-1">
              {employees.map((emp) => (
                <button key={emp.id} type="button" onClick={() => toggleGuest(emp.id)}
                  className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                    guests.includes(emp.id)
                      ? 'bg-suma-600 border-suma-600 text-white'
                      : 'border-gray-300 dark:border-ink-border text-gray-600 dark:text-gray-300 hover:border-suma-400'
                  }`}>
                  {emp.full_name}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving} leftIcon={<Plus className="w-4 h-4" />}>Agendar</Button>
        </div>
      </div>
    </Modal>
  );
}
