# Quick Reply Generator — ChatNow

WID3002 Natural Language Processing, Semester 2 2025/2026, University of Malaya.
**Group 10** — Tan Hao Wen, Lim Zi Yang, Tan Shi Han, Tan Jia Le
**Lecturer:** Dr. Mohamed N. M. Lubani

A messaging PWA that surfaces context-aware quick reply suggestions powered by a Qwen3.5-2B NLP service.

---

## What Has Been Built

### Frontend — ChatNow PWA
- **Next.js 14 App Router** with TypeScript and Tailwind CSS
- **Supabase** (PostgreSQL + Realtime) for message persistence and live updates
- **4 preset users** with fixed UUIDs: Shi Han, Hao Wen, Zi Yang, Jia Le — no registration required, just pick a name to log in
- Real-time messaging (messages appear instantly across tabs/devices)
- WhatsApp-style tick receipts: single grey tick (sent), double grey tick (delivered), double blue tick (read)
- Online presence indicator per user
- **Quick reply suggestion bar** — three pill buttons appear above the input field with candidate replies (see note below)
- PWA manifest (`public/manifest.json`) with app icons

### Key Files
| Path | Purpose |
|---|---|
| `app/login/page.tsx` | User picker / login screen |
| `app/chat/page.tsx` | Contact list / sidebar |
| `app/chat/[userId]/page.tsx` | Individual chat view |
| `components/ChatNowSuggestions.tsx` | Quick reply suggestion bar |
| `components/MessageBubble.tsx` | Message bubble with tick receipts |
| `components/Sidebar.tsx` | Contact list with online indicators |
| `lib/supabase.ts` | Supabase client (reads from `.env.local`) |
| `lib/types.ts` | Shared TypeScript types |

---

## Quick Reply Suggestions — Placeholder Status

> **The suggestion bar currently uses hardcoded placeholder text.**

In `components/ChatNowSuggestions.tsx`, the suggestions are a static array:

```ts
// TODO: Replace with Qwen3.5-2B NLP service call
const SUGGESTIONS = ['On my way!', 'Got it, thanks!', 'Can we talk later?']
```

These three pills are shown for every conversation regardless of context. The integration point for the real NLP model is clearly marked with the `TODO` comment — replacing the array with an API call to the Qwen3.5-2B Python service is the next step.

**Planned flow once NLP is wired in:**
```
Incoming message → POST /suggest → Qwen3.5-2B → 3 reply candidates → suggestion bar
```

---

## Setup

### Prerequisites
- Node.js 18+
- A [Supabase](https://supabase.com) project (free tier is fine)

### 1. Clone and install dependencies

```bash
git clone <repo-url>
cd WID3002_QuickReplyGenerator
npm install
```

### 2. Configure environment variables

Copy the example file and fill in your Supabase credentials:

```bash
cp .env.local.example .env.local
```

Edit `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://<your-project-id>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>
```

Find these values in your Supabase dashboard under **Project Settings → API**.

> **Note:** The app will build without these values (fallback placeholders are set in `lib/supabase.ts`), but real-time messaging will not work until valid credentials are provided.

### 3. Run Supabase SQL migrations

Open the **SQL Editor** in your Supabase dashboard and run the following in order:

```sql
-- Users table
create table users (
  id uuid primary key,
  name text not null,
  is_online boolean default false,
  last_seen timestamptz default now()
);

-- Seed the 4 preset users
insert into users (id, name) values
  ('00000000-0000-0000-0000-000000000001', 'Shi Han'),
  ('00000000-0000-0000-0000-000000000002', 'Hao Wen'),
  ('00000000-0000-0000-0000-000000000003', 'Zi Yang'),
  ('00000000-0000-0000-0000-000000000004', 'Jia Le');

-- Messages table
create table messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid references users(id),
  receiver_id uuid references users(id),
  content text not null,
  is_delivered boolean default false,
  is_read boolean default false,
  created_at timestamptz default now()
);

-- Permissive RLS (demo app — no auth required)
alter table users enable row level security;
alter table messages enable row level security;
create policy "allow all" on users for all using (true) with check (true);
create policy "allow all" on messages for all using (true) with check (true);

-- Enable Realtime
alter publication supabase_realtime add table users;
alter publication supabase_realtime add table messages;
```

### 4. Start the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), pick a user, and start chatting.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 14, TypeScript, Tailwind CSS |
| Database & Realtime | Supabase (PostgreSQL) |
| NLP model (pending) | Qwen3.5-2B via Python service |
| Deployment | Vercel (frontend), separate Python host for NLP |
