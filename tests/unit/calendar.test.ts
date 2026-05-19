import { describe, it, expect, beforeEach } from 'vitest'
import { listEvents, addEvent, clearAll } from '@/lib/calendar/store'

describe('calendar store', () => {
  beforeEach(() => clearAll())

  it('add + list', () => {
    addEvent({
      title: 'A',
      start: '2026-05-20T10:00:00Z',
      end: '2026-05-20T11:00:00Z',
    })
    expect(listEvents().length).toBe(1)
  })

  it('filters by ISO range', () => {
    addEvent({
      title: 'In',
      start: '2026-05-20T10:00:00Z',
      end: '2026-05-20T11:00:00Z',
    })
    addEvent({
      title: 'Out',
      start: '2026-06-20T10:00:00Z',
      end: '2026-06-20T11:00:00Z',
    })
    expect(
      listEvents('2026-05-19T00:00:00Z', '2026-05-21T00:00:00Z').map((e) => e.title),
    ).toEqual(['In'])
  })
})
