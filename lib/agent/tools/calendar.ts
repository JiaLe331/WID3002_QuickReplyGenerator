import { tool } from 'ai'
import { z } from 'zod'
import { listEvents, addEvent } from '@/lib/calendar/store'

export const lookupCalendar = tool({
  description: "List the user's calendar events between two ISO timestamps.",
  inputSchema: z.object({
    startISO: z.string().describe('ISO 8601 start of range'),
    endISO: z.string().describe('ISO 8601 end of range'),
  }),
  execute: async ({ startISO, endISO }) => ({ events: listEvents(startISO, endISO) }),
})

export const createEvent = tool({
  description: "Create a calendar event on the user's local calendar.",
  inputSchema: z.object({
    title: z.string().min(1),
    startISO: z.string(),
    endISO: z.string(),
  }),
  execute: async ({ title, startISO, endISO }) => ({
    event: addEvent({ title, start: startISO, end: endISO }),
  }),
})
