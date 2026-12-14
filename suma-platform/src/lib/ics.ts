// ============================================================
// SUMA — Generación de archivos iCalendar (.ics)
// ------------------------------------------------------------
// Exporta eventos a .ics para importarlos en Outlook / Google Calendar /
// Apple Calendar. Unidireccional (SUMA → tu calendario). El correo del
// perfil se usa como ORGANIZER/identidad del calendario exportado.
// ============================================================

export interface IcsEvent {
  uid: string;
  title: string;
  description?: string | null;
  location?: string | null;
  url?: string | null;         // link de reunión (Teams/Meet/Zoom)
  start: Date;
  end?: Date | null;
  organizerEmail?: string | null;
  /** Minutos antes para el recordatorio (VALARM). Default 10. */
  reminderMinutes?: number;
}

// Formato UTC: 20260115T140000Z
function toIcsUtc(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

// Escapa caracteres especiales de iCalendar.
function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function foldLine(line: string): string {
  // RFC 5545: líneas de máximo 75 octetos; plegado con espacio inicial.
  if (line.length <= 75) return line;
  const chunks: string[] = [];
  let rest = line;
  chunks.push(rest.slice(0, 75));
  rest = rest.slice(75);
  while (rest.length > 74) { chunks.push(' ' + rest.slice(0, 74)); rest = rest.slice(74); }
  if (rest.length) chunks.push(' ' + rest);
  return chunks.join('\r\n');
}

function eventBlock(e: IcsEvent): string[] {
  const end = e.end ?? new Date(e.start.getTime() + 60 * 60000);
  const lines = [
    'BEGIN:VEVENT',
    `UID:${e.uid}`,
    `DTSTAMP:${toIcsUtc(new Date())}`,
    `DTSTART:${toIcsUtc(e.start)}`,
    `DTEND:${toIcsUtc(end)}`,
    `SUMMARY:${esc(e.title)}`,
  ];
  if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
  if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
  if (e.url) lines.push(`URL:${esc(e.url)}`);
  if (e.organizerEmail) lines.push(`ORGANIZER;CN=SUMA:mailto:${e.organizerEmail}`);
  // Recordatorio N minutos antes.
  const mins = e.reminderMinutes ?? 10;
  lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-PT${mins}M`, 'END:VALARM');
  lines.push('END:VEVENT');
  return lines;
}

/** Construye el texto .ics de uno o varios eventos. */
export function buildIcs(events: IcsEvent[], calName = 'SUMA'): string {
  const body = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SUMA//Calendario//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(calName)}`,
    ...events.flatMap(eventBlock),
    'END:VCALENDAR',
  ];
  return body.map(foldLine).join('\r\n');
}

/** Descarga uno o varios eventos como archivo .ics. */
export function downloadIcs(events: IcsEvent[], filename = 'suma-eventos'): void {
  const text = buildIcs(events);
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${filename}.ics`;
  a.click(); URL.revokeObjectURL(url);
}
