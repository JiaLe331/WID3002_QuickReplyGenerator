export interface CalendarEvent {
  id: string
  title: string
  start: string
  end: string
}

const KEY = 'chatnow.calendar'

function read(): CalendarEvent[] {
  if (typeof localStorage === 'undefined') return []
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]')
  } catch {
    return []
  }
}

function write(events: CalendarEvent[]): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(KEY, JSON.stringify(events))
}

export function listEvents(startISO?: string, endISO?: string): CalendarEvent[] {
  const all = read()
  if (!startISO || !endISO) return all
  const s = new Date(startISO).getTime()
  const e = new Date(endISO).getTime()
  return all.filter(
    (ev) => new Date(ev.start).getTime() <= e && new Date(ev.end).getTime() >= s,
  )
}

export function addEvent(ev: Omit<CalendarEvent, 'id'>): CalendarEvent {
  const full: CalendarEvent = { id: crypto.randomUUID(), ...ev }
  write([...read(), full])
  return full
}

export function removeEvent(id: string): void {
  write(read().filter((e) => e.id !== id))
}

export function clearAll(): void {
  if (typeof localStorage === 'undefined') return
  localStorage.removeItem(KEY)
}
