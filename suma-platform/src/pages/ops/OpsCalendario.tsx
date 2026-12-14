// ============================================================
// SUMA — Calendario de la Consola (estilo Outlook)
// Vistas Mes y Semana (por horas), colores por tipo de evento, deadlines de
// tareas/PQRS/RRHH, detalle del evento, exportar a .ics (Outlook/Google) y
// recordatorio local 10 min antes mientras la pestaña está abierta.
// El correo del perfil se usa como organizador del calendario exportado.
// ============================================================
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays, Plus, Trash2, ChevronLeft, ChevronRight, Video, MapPin, Send,
  Download, ExternalLink, Info,
} from 'lucide-react';
import { Card, Button, Alert, Spinner, Field, SelectField, Modal, Badge } from '@/components/ui';
import {
  fetchCalendarItems, createOpsEvent, deleteOpsEvent,
  type CalItem, type CalKind,
} from '@/services/ops';
import { fetchCompanies, type AdminCompany } from '@/services/admin';
import { sendEmail } from '@/services/email';
import { downloadIcs, type IcsEvent } from '@/lib/ics';
import { useAppStore } from '@/store/AppStore';

type View = 'mes' | 'semana';

// Colores por tipo (clase de fondo + texto) estilo Outlook.
const KIND_STYLE: Record<CalKind, { bg: string; dot: string; label: string }> = {
  reunion:      { bg: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',       dot: 'bg-blue-500',    label: 'Reunión' },
  evento:       { bg: 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300', dot: 'bg-purple-500', label: 'Evento' },
  tarea:        { bg: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',    dot: 'bg-amber-500',   label: 'Tarea (vence)' },
  pqrs:         { bg: 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300',        dot: 'bg-rose-500',    label: 'PQRS (vence)' },
  rrhh:         { bg: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300', dot: 'bg-emerald-500', label: 'RRHH' },
  recordatorio: { bg: 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300',           dot: 'bg-gray-500',    label: 'Recordatorio' },
};

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function startOfWeek(d: Date): Date {
  const x = new Date(d); const day = (x.getDay() + 6) % 7; // lunes = 0
  x.setDate(x.getDate() - day); x.setHours(0, 0, 0, 0); return x;
}
function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function ymd(d: Date): string { return d.toISOString().slice(0, 10); }

export default function OpsCalendario() {
  const { state } = useAppStore();
  const myEmail = state.user?.email ?? '';
  const [view, setView] = useState<View>('mes');
  const [cursor, setCursor] = useState(new Date());
  const [items, setItems] = useState<CalItem[]>([]);
  const [companies, setCompanies] = useState<AdminCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [detail, setDetail] = useState<CalItem | null>(null);
  const [showSubscribe, setShowSubscribe] = useState(false);
  const remindedRef = useRef<Set<string>>(new Set());

  // Rango a cargar según la vista (mes completo o semana).
  const range = useMemo(() => {
    if (view === 'semana') {
      const from = startOfWeek(cursor);
      const to = new Date(from); to.setDate(to.getDate() + 6); to.setHours(23, 59, 59);
      return { from, to, label: `Semana del ${from.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}` };
    }
    const from = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const to = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0, 23, 59, 59);
    return { from, to, label: cursor.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }) };
  }, [view, cursor]);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [it, c] = await Promise.all([
        fetchCalendarItems(range.from.toISOString(), range.to.toISOString()),
        fetchCompanies().catch(() => []),
      ]);
      setItems(it); setCompanies(c);
    } catch (e: any) { setError(e?.message || 'No se pudo cargar el calendario. ¿Aplicaste las migraciones 034+?'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [range.from.getTime(), view]);

  // Recordatorio local 10 min antes (mientras la pestaña está abierta).
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      for (const it of items) {
        if (!it.editable) continue; // solo recordar eventos reales
        const start = new Date(it.start).getTime();
        const diff = start - now;
        if (diff > 0 && diff <= 10 * 60000 && !remindedRef.current.has(it.id)) {
          remindedRef.current.add(it.id);
          setInfo(`⏰ En ${Math.round(diff / 60000)} min: ${it.title}`);
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification('SUMA · Recordatorio', { body: it.title });
          }
        }
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [items]);

  // Export .ics de todo lo visible (eventos reales; los deadlines también sirven).
  const exportAll = () => {
    const ics: IcsEvent[] = items.map((it) => ({
      uid: `${it.id}@suma`, title: it.title, description: it.description, location: it.location,
      url: it.meeting_url, start: new Date(it.start), end: it.end ? new Date(it.end) : null,
      organizerEmail: myEmail, reminderMinutes: 10,
    }));
    downloadIcs(ics, `suma-calendario-${ymd(range.from)}`);
    setInfo('Calendario exportado (.ics). Ábrelo en Outlook o Google Calendar para importarlo.');
  };

  const move = (dir: -1 | 1) => {
    if (view === 'semana') setCursor(new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + dir * 7));
    else setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1));
  };

  return (
    <div className="page-container">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <CalendarDays className="w-7 h-7 text-suma-600" />
          <h1 className="text-2xl font-heading font-bold text-gray-900 dark:text-white">Calendario</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Selector de vista */}
          <div className="inline-flex p-1 rounded-lg bg-gray-100 dark:bg-ink-700 gap-1">
            {(['mes', 'semana'] as View[]).map((v) => (
              <button key={v} onClick={() => setView(v)}
                className={`px-3 py-1 rounded-md text-xs font-semibold capitalize transition-colors ${view === v ? 'bg-white dark:bg-ink-800 text-suma-700 dark:text-suma-300 shadow-card' : 'text-gray-500 dark:text-gray-400'}`}>
                {v}
              </button>
            ))}
          </div>
          <Button variant="ghost" size="sm" onClick={() => move(-1)}><ChevronLeft className="w-4 h-4" /></Button>
          <span className="text-sm font-semibold capitalize min-w-[150px] text-center text-gray-900 dark:text-white">{range.label}</span>
          <Button variant="ghost" size="sm" onClick={() => move(1)}><ChevronRight className="w-4 h-4" /></Button>
          <Button variant="ghost" size="sm" onClick={() => setCursor(new Date())}>Hoy</Button>
          <Button variant="secondary" size="sm" onClick={exportAll} leftIcon={<Download className="w-4 h-4" />}>Exportar .ics</Button>
          <Button variant="ghost" size="sm" onClick={() => setShowSubscribe(true)} leftIcon={<ExternalLink className="w-4 h-4" />}>Cómo importar</Button>
          <Button size="sm" onClick={() => setShowForm(true)} leftIcon={<Plus className="w-4 h-4" />}>Agendar</Button>
        </div>
      </div>

      {error && <Alert type="error" className="mb-4">{error}</Alert>}
      {info && <Alert type="success" className="mb-4">{info}</Alert>}

      {/* Leyenda de colores */}
      <div className="flex flex-wrap gap-3 mb-4">
        {(Object.keys(KIND_STYLE) as CalKind[]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5 text-xs text-gray-500">
            <span className={`w-2.5 h-2.5 rounded-full ${KIND_STYLE[k].dot}`} /> {KIND_STYLE[k].label}
          </span>
        ))}
      </div>

      {loading ? <div className="flex justify-center py-16"><Spinner /></div> : (
        view === 'mes'
          ? <MonthGrid cursor={cursor} items={items} onPick={setDetail} />
          : <WeekGrid cursor={cursor} items={items} onPick={setDetail} />
      )}

      {showForm && (
        <EventForm companies={companies} myEmail={myEmail}
          onClose={() => setShowForm(false)}
          onSaved={(msg) => { setShowForm(false); setInfo(msg); load(); }}
          setError={setError} />
      )}
      {detail && (
        <DetailModal item={detail} onClose={() => setDetail(null)}
          onDeleted={() => { setDetail(null); load(); }}
          myEmail={myEmail} setInfo={setInfo} />
      )}
      {showSubscribe && <SubscribeModal myEmail={myEmail} onClose={() => setShowSubscribe(false)} />}
    </div>
  );
}

// ── Vista Mes (grilla 7xN) ──
function MonthGrid({ cursor, items, onPick }: { cursor: Date; items: CalItem[]; onPick: (i: CalItem) => void }) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const gridStart = startOfWeek(first);
  const days: Date[] = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart); d.setDate(gridStart.getDate() + i); return d;
  });
  const today = new Date();
  const byDay = (d: Date) => items.filter((it) => sameDay(new Date(it.start), d)).sort((a, b) => a.start.localeCompare(b.start));

  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-7 border-b border-gray-200 dark:border-ink-border">
        {WEEKDAYS.map((w) => <div key={w} className="px-2 py-2 text-xs font-semibold text-gray-500 text-center">{w}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d, i) => {
          const inMonth = d.getMonth() === cursor.getMonth();
          const dayItems = byDay(d);
          return (
            <div key={i} className={`min-h-[96px] border-b border-r border-gray-100 dark:border-ink-border p-1.5 ${inMonth ? '' : 'bg-gray-50/60 dark:bg-ink-900/40'}`}>
              <div className={`text-xs mb-1 ${sameDay(d, today) ? 'font-bold text-suma-600' : inMonth ? 'text-gray-600 dark:text-gray-300' : 'text-gray-400'}`}>
                {sameDay(d, today) ? <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-suma-600 text-white">{d.getDate()}</span> : d.getDate()}
              </div>
              <div className="space-y-1">
                {dayItems.slice(0, 3).map((it) => (
                  <button key={it.id} onClick={() => onPick(it)}
                    className={`w-full text-left px-1.5 py-0.5 rounded text-[11px] truncate ${KIND_STYLE[it.kind].bg}`}>
                    {it.title}
                  </button>
                ))}
                {dayItems.length > 3 && <p className="text-[10px] text-gray-400 px-1">+{dayItems.length - 3} más</p>}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ── Vista Semana (por horas) ──
function WeekGrid({ cursor, items, onPick }: { cursor: Date; items: CalItem[]; onPick: (i: CalItem) => void }) {
  const weekStart = startOfWeek(cursor);
  const days: Date[] = Array.from({ length: 7 }, (_, i) => { const d = new Date(weekStart); d.setDate(weekStart.getDate() + i); return d; });
  const hours = Array.from({ length: 15 }, (_, i) => i + 6); // 6:00 a 20:00
  const today = new Date();

  const itemsAt = (d: Date, h: number) => items.filter((it) => {
    const s = new Date(it.start); return sameDay(s, d) && s.getHours() === h;
  });

  return (
    <Card className="overflow-x-auto">
      <div className="min-w-[700px]">
        {/* Encabezado de días */}
        <div className="grid grid-cols-8 border-b border-gray-200 dark:border-ink-border sticky top-0 bg-white dark:bg-ink-800 z-10">
          <div className="px-2 py-2 text-xs text-gray-400">Hora</div>
          {days.map((d, i) => (
            <div key={i} className={`px-2 py-2 text-center text-xs font-semibold ${sameDay(d, today) ? 'text-suma-600' : 'text-gray-500'}`}>
              {WEEKDAYS[i]} {d.getDate()}
            </div>
          ))}
        </div>
        {/* Filas por hora */}
        {hours.map((h) => (
          <div key={h} className="grid grid-cols-8 border-b border-gray-100 dark:border-ink-border">
            <div className="px-2 py-1 text-[11px] text-gray-400 text-right">{String(h).padStart(2, '0')}:00</div>
            {days.map((d, i) => (
              <div key={i} className="min-h-[44px] border-l border-gray-100 dark:border-ink-border p-0.5 space-y-0.5">
                {itemsAt(d, h).map((it) => (
                  <button key={it.id} onClick={() => onPick(it)}
                    className={`w-full text-left px-1.5 py-0.5 rounded text-[11px] truncate ${KIND_STYLE[it.kind].bg}`}>
                    {new Date(it.start).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })} {it.title}
                  </button>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </Card>
  );
}

// ── Detalle del evento ──
function DetailModal({ item, onClose, onDeleted, myEmail, setInfo }: {
  item: CalItem; onClose: () => void; onDeleted: () => void; myEmail: string; setInfo: (s: string | null) => void;
}) {
  const start = new Date(item.start);
  const st = KIND_STYLE[item.kind];

  const exportOne = () => {
    const ev: IcsEvent = {
      uid: `${item.id}@suma`, title: item.title, description: item.description, location: item.location,
      url: item.meeting_url, start, end: item.end ? new Date(item.end) : null, organizerEmail: myEmail, reminderMinutes: 10,
    };
    downloadIcs([ev], 'suma-evento');
    setInfo('Evento exportado (.ics).');
  };

  const del = async () => {
    if (!item.editable) return;
    if (!confirm('¿Eliminar este evento del calendario?')) return;
    const realId = item.id.replace(/^ev-/, '');
    await deleteOpsEvent(realId);
    onDeleted();
  };

  return (
    <Modal isOpen onClose={onClose} title={item.title} size="md">
      <div className="p-6 space-y-3">
        <Badge variant={item.kind === 'reunion' ? 'blue' : item.kind === 'tarea' ? 'yellow' : item.kind === 'pqrs' ? 'red' : item.kind === 'rrhh' ? 'green' : 'purple'}>
          {st.label}
        </Badge>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {start.toLocaleString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
          {item.end && ` – ${new Date(item.end).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}`}
        </p>
        {item.description && <p className="text-sm text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-ink-700 rounded-lg p-3 whitespace-pre-wrap">{item.description}</p>}
        {item.location && <p className="text-sm text-gray-600 flex items-center gap-1.5"><MapPin className="w-4 h-4" /> {item.location}</p>}
        {item.meeting_url && <a href={item.meeting_url} target="_blank" rel="noreferrer" className="text-sm text-suma-600 hover:underline inline-flex items-center gap-1.5"><Video className="w-4 h-4" /> Entrar a la reunión</a>}
        {item.link && <a href={item.link} className="text-sm text-suma-600 hover:underline inline-flex items-center gap-1.5"><ExternalLink className="w-4 h-4" /> Ver origen</a>}
        <div className="flex justify-between pt-2">
          <Button variant="ghost" size="sm" onClick={exportOne} leftIcon={<Download className="w-4 h-4" />}>Exportar .ics</Button>
          <div className="flex gap-2">
            {item.editable && <Button variant="ghost" size="sm" onClick={del} className="text-red-600 hover:bg-red-50 dark:hover:bg-red-950" leftIcon={<Trash2 className="w-4 h-4" />}>Eliminar</Button>}
            <Button variant="secondary" size="sm" onClick={onClose}>Cerrar</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ── Sincronizar con Outlook / Gmail (consentimiento del correo) ──
function SubscribeModal({ myEmail, onClose }: { myEmail: string; onClose: () => void }) {
  return (
    <Modal isOpen onClose={onClose} title="Cómo llevar tu calendario a Outlook o Gmail" size="md">
      <div className="p-6 space-y-4 text-sm text-gray-700 dark:text-gray-300">
        <div className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 p-3">
          <Info className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
          <p>
            <strong>Importante:</strong> este botón NO sincroniza solo. Es un instructivo. La sincronización
            es <strong>manual</strong>: descargas un archivo <strong>.ics</strong> y lo importas en tu correo.
            No se actualiza en vivo; si agregas eventos nuevos, vuelves a exportar.
          </p>
        </div>
        <ol className="list-decimal list-inside space-y-1.5">
          <li>Cierra esto y pulsa <strong>Exportar .ics</strong> para descargar tus eventos.</li>
          <li>En <strong>Outlook</strong>: Calendario → Agregar calendario → Cargar desde archivo → elige el .ics.</li>
          <li>En <strong>Google Calendar</strong>: Configuración → Importar y exportar → Importar → elige el .ics.</li>
        </ol>
        <p className="text-xs text-gray-400">
          El correo de tu perfil (<strong>{myEmail || 'tu correo'}</strong>) se usa solo como organizador dentro del
          archivo. SUMA no accede a tu calendario personal. La sincronización automática en dos sentidos (conectar
          tu cuenta Google/Microsoft) llegará en una próxima versión.
        </p>
        <div className="flex justify-end"><Button variant="secondary" onClick={onClose}>Entendido</Button></div>
      </div>
    </Modal>
  );
}

// ── Agendar un evento ──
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
      // Pedir permiso de notificación para el recordatorio local.
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => undefined);
      }
      let msg = 'Evento agendado.';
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
          <Field label="Lugar / sala" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Oficina / dirección / sala" />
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
