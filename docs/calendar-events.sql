-- Calendar events — shared across ALL users (no per-user ownership).
-- Run this in the Supabase SQL editor. Safe to re-run.

create extension if not exists "pgcrypto";

create table if not exists calendar_events (
  id         uuid primary key default gen_random_uuid(),
  title      text        not null,
  start_at   timestamptz not null,
  end_at     timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists calendar_events_start_idx on calendar_events (start_at);

-- Shared calendar: anyone with the anon key may read/write.
alter table calendar_events enable row level security;

drop policy if exists "calendar public read"   on calendar_events;
drop policy if exists "calendar public insert" on calendar_events;
drop policy if exists "calendar public delete" on calendar_events;

create policy "calendar public read"   on calendar_events for select using (true);
create policy "calendar public insert" on calendar_events for insert with check (true);
create policy "calendar public delete" on calendar_events for delete using (true);

-- ---------------------------------------------------------------------------
-- Seed events (relative to whenever you run this). Re-running adds duplicates,
-- so clear first if you want a clean slate:
--   delete from calendar_events;
-- ---------------------------------------------------------------------------
insert into calendar_events (title, start_at, end_at) values
  ('Team standup',        date_trunc('day', now()) + interval '9 hours',                   date_trunc('day', now()) + interval '9 hours 15 minutes'),
  ('Lunch w/ Hao Wen',    date_trunc('day', now()) + interval '12 hours 30 minutes',       date_trunc('day', now()) + interval '13 hours 30 minutes'),
  ('Project sync',        date_trunc('day', now()) + interval '1 day 10 hours',            date_trunc('day', now()) + interval '1 day 11 hours'),
  ('Gym',                 date_trunc('day', now()) + interval '1 day 18 hours',            date_trunc('day', now()) + interval '1 day 19 hours'),
  ('Dentist',             date_trunc('day', now()) + interval '2 days 15 hours',           date_trunc('day', now()) + interval '2 days 16 hours'),
  ('NLP assignment due',  date_trunc('day', now()) + interval '3 days 23 hours',           date_trunc('day', now()) + interval '3 days 23 hours 59 minutes'),
  ('Coffee w/ Mei',       date_trunc('day', now()) + interval '4 days 16 hours',           date_trunc('day', now()) + interval '4 days 17 hours'),
  ('Movie night',         date_trunc('day', now()) + interval '5 days 20 hours',           date_trunc('day', now()) + interval '5 days 22 hours 30 minutes'),
  ('Family dinner',       date_trunc('day', now()) + interval '7 days 19 hours',           date_trunc('day', now()) + interval '7 days 21 hours'),
  ('Flight to KL',        date_trunc('day', now()) + interval '10 days 7 hours',           date_trunc('day', now()) + interval '10 days 9 hours 30 minutes');
