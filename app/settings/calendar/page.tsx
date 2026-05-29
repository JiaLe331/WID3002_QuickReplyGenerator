'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  Clock,
  Plus,
  Trash2,
  CalendarX2,
  X,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  type CalendarEvent,
  listEvents,
  addEvent,
  removeEvent,
} from '@/lib/calendar/store'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// Deterministic colour per event title — keeps a title the same colour
// across the grid and the day panel.
const PALETTE = [
  { bar: 'bg-indigo-500', chip: 'bg-indigo-50 text-indigo-700 ring-indigo-200' },
  { bar: 'bg-violet-500', chip: 'bg-violet-50 text-violet-700 ring-violet-200' },
  { bar: 'bg-sky-500', chip: 'bg-sky-50 text-sky-700 ring-sky-200' },
  { bar: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  { bar: 'bg-amber-500', chip: 'bg-amber-50 text-amber-700 ring-amber-200' },
  { bar: 'bg-rose-500', chip: 'bg-rose-50 text-rose-700 ring-rose-200' },
]

function colorFor(title: string) {
  let h = 0
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

// 6 weeks × 7 days, starting on the Sunday on/before the 1st.
function buildMonthDays(viewMonth: Date): Date[] {
  const first = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1)
  const start = new Date(first)
  start.setDate(first.getDate() - first.getDay())
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    return d
  })
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

function durationLabel(startIso: string, endIso: string) {
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime()
  const mins = Math.max(0, Math.round(ms / 60_000))
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

export default function CalendarPage() {
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<Date>(new Date())
  const [viewMonth, setViewMonth] = useState<Date>(new Date())
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ title: '', start: '', end: '' })

  const refresh = useCallback(async () => {
    const all = await listEvents()
    setEvents(all)
  }, [])

  useEffect(() => {
    listEvents()
      .then(setEvents)
      .catch((e) => console.error('[calendar] load failed', e))
      .finally(() => setLoading(false))
  }, [])

  // Bucket events by local day for fast cell lookup.
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const ev of events) {
      const k = dayKey(new Date(ev.start))
      const arr = map.get(k)
      if (arr) arr.push(ev)
      else map.set(k, [ev])
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())
    }
    return map
  }, [events])

  const monthDays = useMemo(() => buildMonthDays(viewMonth), [viewMonth])

  const dayEvents = byDay.get(dayKey(selected)) ?? []

  const upcomingCount = useMemo(
    () => events.filter((e) => new Date(e.start) >= new Date()).length,
    [events],
  )

  const today = new Date()
  const isToday = sameDay(selected, today)

  function pickDay(d: Date) {
    setSelected(d)
    if (d.getMonth() !== viewMonth.getMonth() || d.getFullYear() !== viewMonth.getFullYear()) {
      setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1))
    }
  }

  function shiftMonth(delta: number) {
    setViewMonth(
      new Date(viewMonth.getFullYear(), viewMonth.getMonth() + delta, 1),
    )
  }

  function goToday() {
    const now = new Date()
    setViewMonth(new Date(now.getFullYear(), now.getMonth(), 1))
    setSelected(now)
  }

  function openAddForm() {
    const start = new Date(selected)
    start.setHours(9, 0, 0, 0)
    const end = new Date(start.getTime() + 3_600_000)
    setForm({ title: '', start: toLocalInput(start), end: toLocalInput(end) })
    setShowForm(true)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title || !form.start || !form.end) return
    setBusy(true)
    try {
      await addEvent({
        title: form.title,
        start: new Date(form.start).toISOString(),
        end: new Date(form.end).toISOString(),
      })
      setShowForm(false)
      await refresh()
    } catch (err) {
      console.error('[calendar] add failed', err)
      alert('Could not save the event. Check your Supabase connection.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRemove(id: string) {
    setBusy(true)
    try {
      await removeEvent(id)
      await refresh()
    } catch (err) {
      console.error('[calendar] remove failed', err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-6xl mx-auto">
      {/* Header */}
      <div className="mb-8 flex items-start gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/30">
          <CalendarDays className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
          <p className="text-sm text-gray-500">
            Events your AI agent can read. Shared across all users.
          </p>
        </div>
        <div className="ml-auto hidden sm:flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-600 shadow-sm">
          <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
          {events.length} total · {upcomingCount} upcoming
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-start">
        {/* Month grid */}
        <div className="rounded-2xl border border-gray-200 bg-white p-2 shadow-sm sm:p-4">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xl font-semibold tracking-tight">
              {viewMonth.toLocaleDateString('en-GB', {
                month: 'long',
                year: 'numeric',
              })}
            </h2>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={goToday}
                className="text-xs"
              >
                Today
              </Button>
              <button
                onClick={() => shiftMonth(-1)}
                className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900"
                aria-label="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                onClick={() => shiftMonth(1)}
                className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900"
                aria-label="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Weekday header */}
          <div className="grid grid-cols-7 border-b border-gray-100 pb-2">
            {WEEKDAYS.map((d) => (
              <div
                key={d}
                className="text-center text-xs font-medium uppercase tracking-wide text-gray-400"
              >
                {d}
              </div>
            ))}
          </div>

          {loading ? (
            <div className="flex h-[28rem] items-center justify-center text-gray-400">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : (
            <div className="grid grid-cols-7 grid-rows-6 gap-1 pt-1">
              {monthDays.map((day) => {
                const inMonth = day.getMonth() === viewMonth.getMonth()
                const dayIsToday = sameDay(day, today)
                const dayIsSelected = sameDay(day, selected)
                const evs = byDay.get(dayKey(day)) ?? []
                return (
                  <button
                    key={day.toISOString()}
                    onClick={() => pickDay(day)}
                    className={cn(
                      'flex min-h-[3.5rem] flex-col gap-1 rounded-lg border p-1 text-left transition sm:min-h-[5.5rem] sm:p-1.5',
                      inMonth
                        ? 'bg-white hover:bg-gray-50'
                        : 'bg-gray-50/60 text-gray-400 hover:bg-gray-100/60',
                      dayIsSelected
                        ? 'border-indigo-400 ring-2 ring-indigo-100'
                        : 'border-gray-100',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-6 w-6 items-center justify-center self-end rounded-full text-xs font-medium',
                        dayIsToday
                          ? 'bg-indigo-600 text-white'
                          : inMonth
                            ? 'text-gray-700'
                            : 'text-gray-400',
                      )}
                    >
                      {day.getDate()}
                    </span>
                    <div className="flex flex-1 flex-col gap-0.5 overflow-hidden">
                      {/* Mobile: compact colour dots */}
                      <div className="flex flex-wrap gap-0.5 sm:hidden">
                        {evs.slice(0, 4).map((ev) => (
                          <span
                            key={ev.id}
                            className={cn('h-1.5 w-1.5 rounded-full', colorFor(ev.title).bar)}
                          />
                        ))}
                      </div>
                      {/* sm+: full text chips */}
                      <div className="hidden flex-col gap-0.5 overflow-hidden sm:flex">
                        {evs.slice(0, 3).map((ev) => {
                          const c = colorFor(ev.title)
                          return (
                            <span
                              key={ev.id}
                              title={`${ev.title} · ${formatTime(ev.start)}`}
                              className={cn(
                                'flex items-center gap-1 truncate rounded px-1 py-0.5 text-[11px] font-medium ring-1 ring-inset',
                                c.chip,
                              )}
                            >
                              <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', c.bar)} />
                              <span className="truncate">{ev.title}</span>
                            </span>
                          )
                        })}
                        {evs.length > 3 && (
                          <span className="px-1 text-[11px] font-medium text-gray-400">
                            +{evs.length - 3} more
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Day panel */}
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm lg:sticky lg:top-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight">
                  {selected.toLocaleDateString('en-GB', {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                  })}
                </h2>
                {isToday && (
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-inset ring-indigo-200">
                    Today
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs text-gray-500">
                {dayEvents.length === 0
                  ? 'Nothing scheduled'
                  : `${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}`}
              </div>
            </div>
            <Button
              size="sm"
              onClick={openAddForm}
              disabled={busy}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" />
              Add
            </Button>
          </div>

          {showForm && (
            <form
              onSubmit={submit}
              className="mt-4 rounded-xl border border-gray-200 bg-gray-50/60 p-3"
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="text-sm font-medium">New event</div>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-3">
                <input
                  className="block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                  placeholder="Event title"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  autoFocus
                />
                <label className="block text-xs font-medium text-gray-600">
                  Starts
                  <input
                    className="mt-1 block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                    type="datetime-local"
                    value={form.start}
                    onChange={(e) => setForm({ ...form, start: e.target.value })}
                  />
                </label>
                <label className="block text-xs font-medium text-gray-600">
                  Ends
                  <input
                    className="mt-1 block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                    type="datetime-local"
                    value={form.end}
                    onChange={(e) => setForm({ ...form, end: e.target.value })}
                  />
                </label>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowForm(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? 'Saving…' : 'Save'}
                </Button>
              </div>
            </form>
          )}

          <div className="mt-4">
            {dayEvents.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 py-10 text-center">
                <CalendarX2 className="mb-2 h-7 w-7 text-gray-300" />
                <div className="text-sm font-medium text-gray-700">
                  No events on this day
                </div>
                <div className="mt-0.5 text-xs text-gray-500">
                  Click <span className="font-medium">Add</span> to create one.
                </div>
              </div>
            ) : (
              <ul className="space-y-2">
                {dayEvents.map((ev) => {
                  const c = colorFor(ev.title)
                  return (
                    <li
                      key={ev.id}
                      className="group relative flex items-center gap-3 overflow-hidden rounded-xl border border-gray-200 bg-white p-3 pl-4 shadow-sm transition hover:border-gray-300 hover:shadow-md"
                    >
                      <span
                        className={cn(
                          'absolute inset-y-2 left-1 w-1 rounded-full',
                          c.bar,
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-gray-900">
                          {ev.title}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-xs text-gray-500">
                          <Clock className="h-3.5 w-3.5" />
                          <span>
                            {formatTime(ev.start)} – {formatTime(ev.end)}
                          </span>
                          <span className="text-gray-300">·</span>
                          <span>{durationLabel(ev.start, ev.end)}</span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => handleRemove(ev.id)}
                        className="text-gray-400 opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
                        aria-label="Remove event"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
