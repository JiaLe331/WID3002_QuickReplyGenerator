'use client'

import { useEffect, useMemo, useState } from 'react'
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
  // yyyy-MM-ddTHH:mm in local TZ for <input type="datetime-local">
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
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
    () => (selected ? events.filter((e) => sameDay(new Date(e.start), selected)) : []),
    [events, selected],
  )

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
    <div className="max-w-4xl">
      <h1 className="text-xl font-semibold mb-1">Calendar</h1>
      <p className="text-sm text-gray-600 mb-6">
        Events the AI agent can read via tools. Stored locally in your browser.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-[auto_1fr] gap-8">
        <div className="rounded-lg border bg-white p-2 inline-block">
          <Calendar
            mode="single"
            selected={selected}
            onSelect={setSelected}
            modifiers={{ hasEvent: eventDates }}
            modifiersClassNames={{
              hasEvent:
                'relative after:content-[""] after:absolute after:bottom-1 after:left-1/2 after:-translate-x-1/2 after:w-1 after:h-1 after:rounded-full after:bg-primary',
            }}
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-medium">
              {selected
                ? selected.toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                  })
                : 'No date selected'}
            </h2>
            <Button size="sm" onClick={openAddForm}>
              + Add event
            </Button>
          </div>

          {showForm && (
            <form
              onSubmit={submit}
              className="mb-4 grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border p-3 bg-white"
            >
              <input
                className="border rounded px-2 py-1 sm:col-span-2 text-sm"
                placeholder="Event title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                autoFocus
              />
              <label className="text-xs text-gray-600">
                Starts
                <input
                  className="block w-full border rounded px-2 py-1 text-sm mt-0.5"
                  type="datetime-local"
                  value={form.start}
                  onChange={(e) => setForm({ ...form, start: e.target.value })}
                />
              </label>
              <label className="text-xs text-gray-600">
                Ends
                <input
                  className="block w-full border rounded px-2 py-1 text-sm mt-0.5"
                  type="datetime-local"
                  value={form.end}
                  onChange={(e) => setForm({ ...form, end: e.target.value })}
                />
              </label>
              <div className="sm:col-span-2 flex gap-2 justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowForm(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Save
                </Button>
              </div>
            </form>
          )}

          {dayEvents.length === 0 ? (
            <div className="text-sm text-gray-500 italic">No events on this day.</div>
          ) : (
            <ul className="space-y-2">
              {dayEvents.map((ev) => (
                <li
                  key={ev.id}
                  className="flex items-center justify-between rounded-lg border p-3 bg-white"
                >
                  <div>
                    <div className="font-medium text-sm">{ev.title}</div>
                    <div className="text-xs text-gray-500">
                      {new Date(ev.start).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      →{' '}
                      {new Date(ev.end).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      removeEvent(ev.id)
                      refresh()
                    }}
                    className="text-red-600 hover:text-red-700"
                  >
                    Remove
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
