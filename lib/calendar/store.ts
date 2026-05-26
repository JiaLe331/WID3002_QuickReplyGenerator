import { supabase } from '@/lib/supabase'

export interface CalendarEvent {
  id: string
  title: string
  start: string
  end: string
}

// DB row shape (snake_case columns) — see docs/calendar-events.sql.
interface EventRow {
  id: string
  title: string
  start_at: string
  end_at: string
}

function fromRow(r: EventRow): CalendarEvent {
  return { id: r.id, title: r.title, start: r.start_at, end: r.end_at }
}

/** Pure overlap filter: event touches the [startISO, endISO] window. */
export function filterByRange(
  events: CalendarEvent[],
  startISO: string,
  endISO: string,
): CalendarEvent[] {
  const s = new Date(startISO).getTime()
  const e = new Date(endISO).getTime()
  return events.filter(
    (ev) => new Date(ev.start).getTime() <= e && new Date(ev.end).getTime() >= s,
  )
}

// Short-lived cache so the agent suggestion path and UI don't each hit the
// network on every read. Busted on any mutation.
let cache: { at: number; events: CalendarEvent[] } | null = null
const TTL_MS = 30_000

export async function fetchEvents(force = false): Promise<CalendarEvent[]> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.events
  const { data, error } = await supabase
    .from('calendar_events')
    .select('*')
    .order('start_at', { ascending: true })
  if (error) {
    console.warn('[calendar] fetch failed; serving stale/empty', error.message)
    return cache?.events ?? []
  }
  const events = (data ?? []).map(fromRow)
  cache = { at: Date.now(), events }
  return events
}

export async function listEvents(
  startISO?: string,
  endISO?: string,
): Promise<CalendarEvent[]> {
  const all = await fetchEvents()
  if (!startISO || !endISO) return all
  return filterByRange(all, startISO, endISO)
}

export async function addEvent(
  ev: Omit<CalendarEvent, 'id'>,
): Promise<CalendarEvent> {
  const { data, error } = await supabase
    .from('calendar_events')
    .insert({ title: ev.title, start_at: ev.start, end_at: ev.end })
    .select('*')
    .single()
  if (error) throw error
  cache = null
  return fromRow(data)
}

export async function removeEvent(id: string): Promise<void> {
  const { error } = await supabase.from('calendar_events').delete().eq('id', id)
  if (error) throw error
  cache = null
}

export async function clearAll(): Promise<void> {
  const { error } = await supabase
    .from('calendar_events')
    .delete()
    .not('id', 'is', null)
  if (error) throw error
  cache = null
}
