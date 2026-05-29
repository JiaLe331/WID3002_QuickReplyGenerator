-- Per-user calendar events for the shared calendar.
--
-- The calendar_events table is shared (no per-user column), so each event is
-- tagged with its owner in the title using a " · " separator, e.g.
-- "Zi Yang · Gym". The agent reads the next 7 days regardless of who is
-- replying, so name-tagged titles let suggestions reference specific people's
-- schedules ("Zi Yang has gym at 6:30").
--
-- Run this in the Supabase SQL editor (NOT via the anon key — the anon role
-- has no write grant on this table). Requires docs/calendar-events.sql to have
-- created the table first.
--
-- Idempotent: removes any prior " · "-tagged rows before inserting, so the
-- generic seed from docs/calendar-events.sql is left untouched.

delete from calendar_events where title like '% · %';

insert into calendar_events (title, start_at, end_at) values
  -- Jia Le
  ('Jia Le · Badminton',              date_trunc('day', now()) + interval '0 days 19 hours',  date_trunc('day', now()) + interval '0 days 20 hours 30 minutes'),
  ('Jia Le · Group project meeting',  date_trunc('day', now()) + interval '2 days 14 hours',  date_trunc('day', now()) + interval '2 days 15 hours'),
  ('Jia Le · Dentist appointment',    date_trunc('day', now()) + interval '4 days 11 hours',  date_trunc('day', now()) + interval '4 days 11 hours 45 minutes'),

  -- Zi Yang
  ('Zi Yang · Gym',                   date_trunc('day', now()) + interval '0 days 18 hours 30 minutes', date_trunc('day', now()) + interval '0 days 19 hours 30 minutes'),
  ('Zi Yang · NLP assignment due',    date_trunc('day', now()) + interval '3 days 23 hours',  date_trunc('day', now()) + interval '3 days 23 hours 59 minutes'),
  ('Zi Yang · Coffee w/ Mei',         date_trunc('day', now()) + interval '5 days 16 hours',  date_trunc('day', now()) + interval '5 days 17 hours'),

  -- Shi Han
  ('Shi Han · Lab session',           date_trunc('day', now()) + interval '1 day 10 hours',   date_trunc('day', now()) + interval '1 day 12 hours'),
  ('Shi Han · Movie night',           date_trunc('day', now()) + interval '5 days 20 hours',  date_trunc('day', now()) + interval '5 days 22 hours 30 minutes'),
  ('Shi Han · Family dinner',         date_trunc('day', now()) + interval '6 days 19 hours',  date_trunc('day', now()) + interval '6 days 21 hours'),

  -- Hao Wen
  ('Hao Wen · Team standup',          date_trunc('day', now()) + interval '0 days 9 hours',   date_trunc('day', now()) + interval '0 days 9 hours 15 minutes'),
  ('Hao Wen · Internship interview',  date_trunc('day', now()) + interval '2 days 15 hours',  date_trunc('day', now()) + interval '2 days 16 hours'),
  ('Hao Wen · Futsal',                date_trunc('day', now()) + interval '4 days 21 hours',  date_trunc('day', now()) + interval '4 days 22 hours 30 minutes');
