// ============================================================
// SUMA Platform — Servicio de Calendario (reuniones y entregas)
// Eventos por empresa: reuniones admin<->empleados y entregas de tareas,
// con invitados de la organización y link de sala (Teams/Meet/presencial).
// ============================================================
import { supabase } from '@/services/supabase';

export type CalendarEventType = 'reunion' | 'entrega' | 'recordatorio' | 'otro';

export const EVENT_TYPE_LABEL: Record<CalendarEventType, string> = {
  reunion: 'Reunión',
  entrega: 'Entrega de tarea',
  recordatorio: 'Recordatorio',
  otro: 'Otro',
};

export interface CalendarGuest {
  id: string;
  event_id: string;
  employee_id: string | null;
  employee_name?: string;
  response: 'pendiente' | 'acepta' | 'rechaza';
}

export interface CalendarEvent {
  id: string;
  company_id: string;
  type: CalendarEventType;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  location: string | null;
  meeting_url: string | null;
  task_id: string | null;
  created_at: string;
  guests?: CalendarGuest[];
}

export interface CalendarEventInput {
  type?: CalendarEventType;
  title: string;
  description?: string | null;
  starts_at: string;         // ISO
  ends_at?: string | null;
  all_day?: boolean;
  location?: string | null;
  meeting_url?: string | null;
  task_id?: string | null;
  guest_employee_ids?: string[];
}

/** Eventos del mes (o rango). Incluye invitados con nombre del empleado. */
export async function fetchEvents(fromISO?: string, toISO?: string): Promise<CalendarEvent[]> {
  let q = supabase
    .from('calendar_events')
    .select('*, calendar_event_guests(id, event_id, employee_id, response, employees:employee_id(full_name))')
    .order('starts_at');
  if (fromISO) q = q.gte('starts_at', fromISO);
  if (toISO) q = q.lte('starts_at', toISO);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((e: any) => ({
    ...e,
    guests: (e.calendar_event_guests ?? []).map((g: any) => ({
      id: g.id, event_id: g.event_id, employee_id: g.employee_id,
      response: g.response, employee_name: g.employees?.full_name ?? null,
    })),
  })) as CalendarEvent[];
}

/** Crea un evento y sus invitados (empleados). */
export async function createEvent(companyId: string, input: CalendarEventInput): Promise<void> {
  const { guest_employee_ids, ...ev } = input;
  const { data, error } = await supabase
    .from('calendar_events')
    .insert({ company_id: companyId, ...ev })
    .select('id')
    .single();
  if (error) throw error;
  const eventId = data?.id as string;

  if (eventId && guest_employee_ids && guest_employee_ids.length > 0) {
    const rows = guest_employee_ids.map((employee_id) => ({ event_id: eventId, employee_id }));
    const { error: gErr } = await supabase.from('calendar_event_guests').insert(rows);
    if (gErr) throw gErr;
  }
}

export async function deleteEvent(id: string): Promise<void> {
  const { error } = await supabase.from('calendar_events').delete().eq('id', id);
  if (error) throw error;
}
