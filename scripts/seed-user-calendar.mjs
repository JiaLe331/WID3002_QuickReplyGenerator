// Seed per-user calendar events into the shared Supabase calendar.
//
// The calendar_events table is shared (no per-user column), so we tag the
// owner in the title with a " · " separator, e.g. "Zi Yang · Gym". The agent
// reads the next 7 days regardless of who is replying, so name-tagged titles
// let suggestions reference specific people's schedules.
//
// Idempotent: deletes only previously-seeded "Name · ..." rows (leaves the
// generic docs/calendar-events.sql seed untouched), then re-inserts.
//
// Run:  node scripts/seed-user-calendar.mjs

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const __dirname = dirname(fileURLToPath(import.meta.url))

// --- read .env (URL + anon key) ------------------------------------------
function readEnv() {
  const text = readFileSync(join(__dirname, '..', '.env'), 'utf8')
  const env = {}
  for (const line of text.split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m) env[m[1]] = m[2].trim()
  }
  return env
}

const env = readEnv()
const url = env.NEXT_PUBLIC_SUPABASE_URL
// Prefer the service-role key — the anon role has no write grant on
// calendar_events. Service role bypasses RLS and table grants.
const key = env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY
if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL / key in .env')
  process.exit(1)
}
const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
})

// --- helpers --------------------------------------------------------------
const OWNERS = ['Jia Le', 'Zi Yang', 'Shi Han', 'Hao Wen']

// midnight today, local time
function dayBase() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}
// event at (dayOffset days from today, hour:min) lasting `durMin` minutes
function at(dayOffset, hour, min, durMin) {
  const start = new Date(dayBase())
  start.setDate(start.getDate() + dayOffset)
  start.setHours(hour, min, 0, 0)
  const end = new Date(start.getTime() + durMin * 60_000)
  return { start: start.toISOString(), end: end.toISOString() }
}

// owner -> [ {title, dayOffset, hour, min, durMin} ]  (spread across next 7 days)
const PLAN = {
  'Jia Le': [
    { title: 'Badminton', d: 0, h: 19, m: 0, dur: 90 },
    { title: 'Group project meeting', d: 2, h: 14, m: 0, dur: 60 },
    { title: 'Dentist appointment', d: 4, h: 11, m: 0, dur: 45 },
  ],
  'Zi Yang': [
    { title: 'Gym', d: 0, h: 18, m: 30, dur: 60 },
    { title: 'NLP assignment due', d: 3, h: 23, m: 0, dur: 59 },
    { title: 'Coffee w/ Mei', d: 5, h: 16, m: 0, dur: 60 },
  ],
  'Shi Han': [
    { title: 'Lab session', d: 1, h: 10, m: 0, dur: 120 },
    { title: 'Movie night', d: 5, h: 20, m: 0, dur: 150 },
    { title: 'Family dinner', d: 6, h: 19, m: 0, dur: 120 },
  ],
  'Hao Wen': [
    { title: 'Team standup', d: 0, h: 9, m: 0, dur: 15 },
    { title: 'Internship interview', d: 2, h: 15, m: 0, dur: 60 },
    { title: 'Futsal', d: 4, h: 21, m: 0, dur: 90 },
  ],
}

async function main() {
  // 1. clear previously-seeded "Name · ..." rows (best-effort — the anon role
  //    may lack DELETE grant; if so we just skip and inserts may duplicate).
  let cleared = 0
  for (const owner of OWNERS) {
    const { error, count } = await supabase
      .from('calendar_events')
      .delete({ count: 'exact' })
      .like('title', `${owner} · %`)
    if (error) {
      console.warn(`(clear skipped — ${error.message}; re-runs may duplicate)`)
      break
    }
    cleared += count ?? 0
  }
  if (cleared) console.log(`Cleared ${cleared} old per-user events.`)

  // 2. build + insert
  const rows = []
  for (const owner of OWNERS) {
    for (const e of PLAN[owner]) {
      const { start, end } = at(e.d, e.h, e.m, e.dur)
      rows.push({ title: `${owner} · ${e.title}`, start_at: start, end_at: end })
    }
  }

  const { data, error } = await supabase
    .from('calendar_events')
    .insert(rows)
    .select('title, start_at')
  if (error) {
    console.error('insert failed:', error.message)
    process.exit(1)
  }

  console.log(`Inserted ${data.length} per-user events:`)
  for (const r of data.sort((a, b) => a.start_at.localeCompare(b.start_at))) {
    console.log(`  ${new Date(r.start_at).toLocaleString()}  —  ${r.title}`)
  }
}

main()
