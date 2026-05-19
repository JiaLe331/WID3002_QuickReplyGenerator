'use client'

import { useEffect, useState } from 'react'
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

export default function CalendarPage() {
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [form, setForm] = useState({ title: '', start: '', end: '' })

  function refresh() {
    setEvents(listEvents())
  }

  useEffect(() => {
    const existing = listEvents()
    if (existing.length === 0) SEED.forEach((s) => addEvent(s))
    refresh()
  }, [])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title || !form.start || !form.end) return
    addEvent({
      title: form.title,
      start: new Date(form.start).toISOString(),
      end: new Date(form.end).toISOString(),
    })
    setForm({ title: '', start: '', end: '' })
    refresh()
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-xl font-semibold mb-1">Fake calendar</h1>
      <p className="text-sm text-gray-600 mb-6">
        Demo data the AI agent can read via tools. Stored in browser localStorage; not synced.
      </p>
      <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-4 gap-2 mb-6">
        <input
          className="border rounded px-2 py-1 sm:col-span-2"
          placeholder="Title"
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
        />
        <input
          className="border rounded px-2 py-1"
          type="datetime-local"
          value={form.start}
          onChange={(e) => setForm({ ...form, start: e.target.value })}
        />
        <input
          className="border rounded px-2 py-1"
          type="datetime-local"
          value={form.end}
          onChange={(e) => setForm({ ...form, end: e.target.value })}
        />
        <button className="sm:col-span-4 bg-primary text-white rounded px-3 py-1.5 text-sm">
          Add event
        </button>
      </form>
      <ul className="space-y-2">
        {events.map((ev) => (
          <li
            key={ev.id}
            className="flex items-center justify-between border rounded p-2 bg-white"
          >
            <div>
              <div className="font-medium text-sm">{ev.title}</div>
              <div className="text-xs text-gray-500">
                {new Date(ev.start).toLocaleString()} → {new Date(ev.end).toLocaleString()}
              </div>
            </div>
            <button
              onClick={() => {
                removeEvent(ev.id)
                refresh()
              }}
              className="text-red-600 text-sm"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
