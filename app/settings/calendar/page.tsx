'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  Clock,
  Plus,
  Trash2,
  CalendarX2,
  X,
} from 'lucide-react'
import { Calendar } from '@/components/ui/calendar'
import { Button } from '@/components/ui/button'
import {
  type CalendarEvent,
  listEvents,
  addEvent,
  removeEvent,
} from '@/lib/calendar/store'

const SEED: Omit<CalendarEvent, 'id'>[] = [
  {
    title: 'Team standup',
    start: new Date(Date.now() + 86_400_000).toISOString(),
    end: new Date(Date.now() + 86_400_000 + 1_800_000).toISOString(),
  },
  {
    title: 'Lunch w/ Hao Wen',
    start: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    end: new Date(Date.now() + 2 * 86_400_000 + 3_600_000).toISOString(),
  },
  {
    title: 'Gym',
    start: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    end: new Date(Date.now() + 3 * 86_400_000 + 3_600_000).toISOString(),
  },
]

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], {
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
  const [selected, setSelected] = useState<Date | undefined>(new Date())
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ title: '', start: '', end: '' })

  function refresh() {
    setEvents(listEvents())
  }

  useEffect(() => {
    if (listEvents().length === 0) SEED.forEach((s) => addEvent(s))
    refresh()
  }, [])

  const eventDates = useMemo(
    () => events.map((e) => new Date(e.start)),
    [events],
  )

  const dayEvents = useMemo(
    () =>
      selected
        ? events
            .filter((e) => sameDay(new Date(e.start), selected))
            .sort(
              (a, b) =>
                new Date(a.start).getTime() - new Date(b.start).getTime(),
            )
        : [],
    [events, selected],
  )

  const upcomingCount = useMemo(
    () => events.filter((e) => new Date(e.start) >= new Date()).length,
    [events],
  )

  const isToday = selected ? sameDay(selected, new Date()) : false

  function openAddForm() {
    const base = selected ?? new Date()
    const start = new Date(base)
    start.setHours(9, 0, 0, 0)
    const end = new Date(start.getTime() + 3_600_000)
    setForm({ title: '', start: toLocalInput(start), end: toLocalInput(end) })
    setShowForm(true)
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title || !form.start || !form.end) return
    addEvent({
      title: form.title,
      start: new Date(form.start).toISOString(),
      end: new Date(form.end).toISOString(),
    })
    setShowForm(false)
    refresh()
  }

  return (
    <div className="max-w-5xl mx-auto">
      {/* Header */}
      <div className="mb-8 flex items-start gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/30">
          <CalendarDays className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
          <p className="text-sm text-gray-500">
            Events your AI agent can read. Stored locally in your browser.
          </p>
        </div>
        <div className="ml-auto hidden sm:flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-600 shadow-sm">
          <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
          {events.length} total · {upcomingCount} upcoming
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr] gap-6">
        {/* Calendar card */}
        <div className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm h-fit">
          <Calendar
            mode="single"
            selected={selected}
            onSelect={setSelected}
            className="[--cell-size:2.25rem]"
            modifiers={{ hasEvent: eventDates }}
            modifiersClassNames={{
              hasEvent:
                'relative after:content-[""] after:absolute after:bottom-1 after:left-1/2 after:-translate-x-1/2 after:w-1.5 after:h-1.5 after:rounded-full after:bg-indigo-500',
            }}
          />
        </div>

        {/* Events panel */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight">
                  {selected
                    ? selected.toLocaleDateString(undefined, {
                        weekday: 'long',
                        month: 'long',
                        day: 'numeric',
                      })
                    : 'No date selected'}
                </h2>
                {isToday && (
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-inset ring-indigo-200">
                    Today
                  </span>
                )}
              </div>
              <div className="text-xs text-gray-500 mt-0.5">
                {dayEvents.length === 0
                  ? 'Nothing scheduled'
                  : `${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}`}
              </div>
            </div>
            <Button size="sm" onClick={openAddForm} className="gap-1.5">
              <Plus className="h-4 w-4" />
              Add event
            </Button>
          </div>

          {showForm && (
            <form
              onSubmit={submit}
              className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between mb-3">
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  className="sm:col-span-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                  placeholder="Event title"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  autoFocus
                />
                <label className="block text-xs font-medium text-gray-600">
                  Starts
                  <input
                    className="mt-1 block w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                    type="datetime-local"
                    value={form.start}
                    onChange={(e) =>
                      setForm({ ...form, start: e.target.value })
                    }
                  />
                </label>
                <label className="block text-xs font-medium text-gray-600">
                  Ends
                  <input
                    className="mt-1 block w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                    type="datetime-local"
                    value={form.end}
                    onChange={(e) => setForm({ ...form, end: e.target.value })}
                  />
                </label>
              </div>
              <div className="mt-3 flex gap-2 justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowForm(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Save event
                </Button>
              </div>
            </form>
          )}

          {dayEvents.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white/50 py-12 text-center">
              <CalendarX2 className="h-8 w-8 text-gray-300 mb-2" />
              <div className="text-sm font-medium text-gray-700">
                No events on this day
              </div>
              <div className="text-xs text-gray-500 mt-0.5">
                Click <span className="font-medium">Add event</span> to create
                one.
              </div>
            </div>
          ) : (
            <ul className="space-y-2">
              {dayEvents.map((ev) => (
                <li
                  key={ev.id}
                  className="group relative flex items-center gap-3 overflow-hidden rounded-xl border border-gray-200 bg-white p-3 pl-4 shadow-sm transition hover:shadow-md hover:border-gray-300"
                >
                  <span className="absolute inset-y-2 left-1 w-1 rounded-full bg-gradient-to-b from-indigo-500 to-violet-500" />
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
                    onClick={() => {
                      removeEvent(ev.id)
                      refresh()
                    }}
                    className="text-gray-400 opacity-0 transition group-hover:opacity-100 hover:bg-red-50 hover:text-red-600"
                    aria-label="Remove event"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
