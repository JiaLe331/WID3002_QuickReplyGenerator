import { describe, it, expect } from 'vitest'
import { filterByRange, type CalendarEvent } from '@/lib/calendar/store'

const ev = (title: string, start: string, end: string): CalendarEvent => ({
  id: title,
  title,
  start,
  end,
})

describe('calendar filterByRange', () => {
  const events = [
    ev('In', '2026-05-20T10:00:00Z', '2026-05-20T11:00:00Z'),
    ev('Out', '2026-06-20T10:00:00Z', '2026-06-20T11:00:00Z'),
  ]

  it('keeps events overlapping the window', () => {
    expect(
      filterByRange(events, '2026-05-19T00:00:00Z', '2026-05-21T00:00:00Z').map(
        (e) => e.title,
      ),
    ).toEqual(['In'])
  })

  it('drops events outside the window', () => {
    expect(
      filterByRange(events, '2026-07-01T00:00:00Z', '2026-07-02T00:00:00Z'),
    ).toEqual([])
  })

  it('counts an event that straddles the window edge', () => {
    const straddler = [ev('Edge', '2026-05-20T23:00:00Z', '2026-05-21T01:00:00Z')]
    expect(
      filterByRange(straddler, '2026-05-21T00:00:00Z', '2026-05-21T06:00:00Z')
        .length,
    ).toBe(1)
  })
})
