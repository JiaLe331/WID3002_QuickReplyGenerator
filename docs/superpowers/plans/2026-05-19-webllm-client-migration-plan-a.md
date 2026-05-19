# WebLLM Client-Side Migration — Plan A

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the FastAPI/MLX server and deliver every runtime feature (chat suggestions, slash commands, fake calendar, model management) in the browser via WebLLM + Vercel AI SDK.

**Architecture:** A WebLLM `MLCEngine` runs in a Web Worker and exposes an OpenAI-shape chat API. The AI SDK uses a custom `openai-compatible` provider whose `fetch` forwards directly to that engine, so `streamText({ tools, stopWhen })` runs an agent loop fully in-process. Tools cover language detection, history summarization, tone selection, fake-calendar reads/writes, and final reply generation. Slash commands (`/summarize`, `/translate`, `/tone`, `/calendar`) hit the same agent but render ephemeral bubbles that never reach Supabase. A settings page handles per-model download/remove via WebLLM's cache APIs.

**Tech Stack:** Next.js 14 App Router, TypeScript, Tailwind, Supabase (existing); `@mlc-ai/web-llm`, `ai` (Vercel AI SDK ≥ 5), `@ai-sdk/openai-compatible`, `zod`, `vitest`, `@playwright/test`.

**Spec:** `docs/superpowers/specs/2026-05-19-webllm-aisdk-migration-design.md`

**Branch:** work directly on the current branch (already `main` per gitStatus). Frequent commits.

---

## File Map

| Path | Role |
|---|---|
| `lib/llm/registry.ts` | Model id → MLC config (base, finetuned). Computes `available` flag. |
| `lib/llm/worker.ts` | Web Worker entry that owns `MLCEngine`. |
| `lib/llm/engine.ts` | Main-thread proxy: `loadModel`, `unloadModel`, `deleteModel`, `getStatus`, `openAIChat`, `setActiveModel`. |
| `lib/llm/aisdk-provider.ts` | `openai-compatible` provider whose `fetch` calls `engine.openAIChat`. |
| `lib/agent/tools/detect-language.ts` | Pure tool, char-set heuristic. |
| `lib/agent/tools/summarize-history.ts` | Tool wrapping nested `generateText`. |
| `lib/agent/tools/pick-tone.ts` | Tool wrapping `generateObject(z.enum)`. |
| `lib/agent/tools/calendar.ts` | `lookup_calendar` + `create_event` tools, reads/writes `lib/calendar/store.ts`. |
| `lib/agent/tools/generate-replies.ts` | Terminal tool, `generateObject({replies:[3]})`. |
| `lib/agent/index.ts` | `runAgent({purpose, messages, replyAs})`. |
| `lib/calendar/store.ts` | localStorage CRUD for fake events. |
| `lib/slash/parse.ts` | `parseSlash(text)` → `{cmd,arg}` discriminated union. |
| `lib/slash/router.ts` | Maps parsed slash → agent purpose; returns ephemeral bubble payload. |
| `components/ChatNowSuggestions.tsx` | Rewritten: calls agent via `useAgentSuggestions`. |
| `components/EphemeralBubble.tsx` | New bubble variant with 🔒 badge. |
| `components/ModelStatusBadge.tsx` | Header chip showing active model + load state. |
| `app/settings/layout.tsx` | Shared settings shell + sidebar. |
| `app/settings/models/page.tsx` | Per-model cards (download / use / remove). |
| `app/settings/calendar/page.tsx` | CRUD UI for fake events. |
| `app/chat/[userId]/page.tsx` | Wire ephemeral bubbles + slash intercept into existing chat. |
| `vitest.config.ts` | Vitest setup. |
| `playwright.config.ts` | Playwright setup. |
| `tests/unit/*.test.ts` | Unit tests for tools, parser, registry. |
| `tests/e2e/*.spec.ts` | Browser tests (WebGPU stubbed). |
| `backend/api/main.py` | **DELETE.** |
| `backend/requirements.txt` | Drop fastapi+uvicorn+pydantic; keep mlx-lm. |
| `next.config.mjs` | Add `serverComponentsExternalPackages` for `@mlc-ai/web-llm`; `webpack` config to ignore node-only deps. |
| `package.json` | New deps + test scripts. |

---

## Task 1: Add test framework + dependencies

**Files:**
- Modify: `package.json`
- Create: `vitest.config.ts`, `playwright.config.ts`, `tests/.gitkeep`

- [ ] **1.1** Add deps:
```bash
npm install @mlc-ai/web-llm ai @ai-sdk/openai-compatible zod
npm install --save-dev vitest @vitest/ui jsdom @playwright/test
npx playwright install chromium
```

- [ ] **1.2** Add scripts to `package.json` under `"scripts"`:
```json
"test": "vitest run",
"test:watch": "vitest",
"e2e": "playwright test"
```

- [ ] **1.3** Create `vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config'
import path from 'node:path'
export default defineConfig({
  test: { environment: 'jsdom', globals: true, include: ['tests/unit/**/*.test.ts'] },
  resolve: { alias: { '@': path.resolve(__dirname, '.') } },
})
```

- [ ] **1.4** Create `playwright.config.ts`:
```ts
import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests/e2e',
  webServer: { command: 'npm run dev', port: 3000, reuseExistingServer: true },
  use: { baseURL: 'http://localhost:3000', headless: true },
})
```

- [ ] **1.5** Commit: `chore: add vitest + playwright + WebLLM/AI SDK deps`.

---

## Task 2: Model registry

**Files:**
- Create: `lib/llm/registry.ts`, `tests/unit/registry.test.ts`

- [ ] **2.1** Write test `tests/unit/registry.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { MODELS, modelIds } from '@/lib/llm/registry'

describe('registry', () => {
  it('exposes base + finetuned ids', () => {
    expect(modelIds).toEqual(['base', 'finetuned'])
  })
  it('base uses WebLLM prebuilt and has no modelUrl', () => {
    expect(MODELS.base.modelUrl).toBeUndefined()
    expect(MODELS.base.mlcId).toMatch(/Qwen3-1\.7B/)
  })
  it('finetuned advertises a local /models/ URL', () => {
    expect(MODELS.finetuned.modelUrl).toMatch(/^\/models\//)
  })
})
```

- [ ] **2.2** Run: `npm test -- registry` → expect FAIL "Cannot find module".

- [ ] **2.3** Create `lib/llm/registry.ts`:
```ts
export type ModelId = 'base' | 'finetuned'

export interface ModelConfig {
  id: ModelId
  mlcId: string
  label: string
  sizeMB: number
  /** Local URL prefix served from public/ for non-registry models. */
  modelUrl?: string
  /** WASM library URL for non-registry models. */
  modelLib?: string
}

export const MODELS: Record<ModelId, ModelConfig> = {
  base: {
    id: 'base',
    mlcId: 'Qwen3-1.7B-q4f16_1-MLC',
    label: 'Qwen3-1.7B (base)',
    sizeMB: 1024,
  },
  finetuned: {
    id: 'finetuned',
    mlcId: 'Qwen3-1.7B-quickreply-q4f16_1-MLC',
    label: 'Qwen3-1.7B (fine-tuned)',
    sizeMB: 1024,
    modelUrl: '/models/qwen3-1.7b-quickreply-MLC/',
    modelLib:
      '/models/qwen3-1.7b-quickreply-MLC/qwen3-1.7b-q4f16_1-ctx4k_cs1k-webgpu.wasm',
  },
}

export const modelIds: ModelId[] = ['base', 'finetuned']
```

- [ ] **2.4** Run: `npm test -- registry` → PASS.

- [ ] **2.5** Commit: `feat(llm): add model registry`.

---

## Task 3: WebLLM worker + main-thread engine

**Files:**
- Create: `lib/llm/worker.ts`, `lib/llm/engine.ts`

- [ ] **3.1** Create `lib/llm/worker.ts`:
```ts
import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm'
const handler = new WebWorkerMLCEngineHandler()
self.onmessage = (msg) => handler.onmessage(msg)
```

- [ ] **3.2** Create `lib/llm/engine.ts`:
```ts
'use client'
import {
  CreateWebWorkerMLCEngine,
  WebWorkerMLCEngine,
  InitProgressReport,
  AppConfig,
  prebuiltAppConfig,
} from '@mlc-ai/web-llm'
import { MODELS, ModelId } from './registry'

type Status = 'not-downloaded' | 'downloading' | 'ready'

let workerEngine: WebWorkerMLCEngine | null = null
const statuses: Record<ModelId, Status> = { base: 'not-downloaded', finetuned: 'not-downloaded' }
let activeModel: ModelId | null = null

function buildAppConfig(): AppConfig {
  const cfg: AppConfig = JSON.parse(JSON.stringify(prebuiltAppConfig))
  // Register the finetuned model if its files exist (best-effort; failure surfaces at load time).
  const ft = MODELS.finetuned
  if (ft.modelUrl && !cfg.model_list.find((m) => m.model_id === ft.mlcId)) {
    cfg.model_list.push({
      model: ft.modelUrl,
      model_id: ft.mlcId,
      model_lib: ft.modelLib!,
    })
  }
  return cfg
}

async function ensureWorker(): Promise<WebWorkerMLCEngine> {
  if (workerEngine) return workerEngine
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  workerEngine = await CreateWebWorkerMLCEngine(worker, MODELS.base.mlcId, {
    appConfig: buildAppConfig(),
    // Don't auto-init a model; do that explicitly.
    initProgressCallback: () => {},
  }, /* chatOpts */ undefined as any).catch(() => {
    // CreateWebWorkerMLCEngine eagerly loads. If you want lazy load, use new WebWorkerMLCEngine(...) directly.
    return new WebWorkerMLCEngine(worker, { appConfig: buildAppConfig() })
  })
  // Defensive: if the lazy fallback was used, workerEngine is set above.
  return workerEngine!
}

export async function loadModel(
  id: ModelId,
  onProgress?: (p: InitProgressReport) => void,
): Promise<void> {
  const engine = await ensureWorker()
  statuses[id] = 'downloading'
  engine.setInitProgressCallback((p) => onProgress?.(p))
  await engine.reload(MODELS[id].mlcId)
  statuses[id] = 'ready'
  activeModel = id
}

export async function unloadModel(): Promise<void> {
  if (!workerEngine) return
  await workerEngine.unload()
  if (activeModel) statuses[activeModel] = 'not-downloaded'
  activeModel = null
}

export async function deleteModel(id: ModelId): Promise<void> {
  // Unload if currently active.
  if (activeModel === id) await unloadModel()
  const { deleteModelAllInfoInCache } = await import('@mlc-ai/web-llm')
  await deleteModelAllInfoInCache(MODELS[id].mlcId)
  statuses[id] = 'not-downloaded'
}

export function getStatus(id: ModelId): Status {
  return statuses[id]
}

export function getActiveModel(): ModelId | null {
  return activeModel
}

export async function setActiveModel(id: ModelId, onProgress?: (p: InitProgressReport) => void) {
  await loadModel(id, onProgress)
  localStorage.setItem('chatnow.activeModel', id)
}

export async function openAIChat(
  body: any,
): Promise<ReadableStream<Uint8Array> | Record<string, unknown>> {
  const engine = await ensureWorker()
  if (!activeModel) throw new Error('No active model. Load one in Settings → Models.')
  return engine.chat.completions.create(body) as any
}
```

- [ ] **3.3** Commit: `feat(llm): WebLLM worker + engine proxy`.

---

## Task 4: AI SDK provider shim

**Files:**
- Create: `lib/llm/aisdk-provider.ts`, `tests/unit/aisdk-provider.test.ts`

- [ ] **4.1** Write test `tests/unit/aisdk-provider.test.ts` (mocks `engine.openAIChat`):
```ts
import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/llm/engine', () => ({
  openAIChat: vi.fn(async (body: any) => {
    if (body.stream) {
      return new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n'))
          c.enqueue(new TextEncoder().encode('data: [DONE]\n\n'))
          c.close()
        },
      })
    }
    return { choices: [{ message: { content: 'hi' } }] }
  }),
  getActiveModel: () => 'base',
}))

import { webllm } from '@/lib/llm/aisdk-provider'

describe('webllm AI SDK provider', () => {
  it('exposes a callable model factory', () => {
    expect(typeof webllm).toBe('function')
    expect(webllm('base').modelId).toContain('Qwen3')
  })
})
```

- [ ] **4.2** Run: `npm test -- aisdk-provider` → FAIL.

- [ ] **4.3** Create `lib/llm/aisdk-provider.ts`:
```ts
'use client'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { openAIChat } from './engine'
import { MODELS, ModelId } from './registry'

const webllmFetch: typeof fetch = async (_url, init) => {
  const body = JSON.parse((init?.body as string) ?? '{}')
  const out = await openAIChat(body)
  if (body.stream) {
    return new Response(out as ReadableStream<Uint8Array>, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    })
  }
  return new Response(JSON.stringify(out), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

const provider = createOpenAICompatible({
  name: 'webllm',
  baseURL: 'http://webllm.local/v1',
  fetch: webllmFetch as any,
})

export function webllm(id: ModelId) {
  return provider(MODELS[id].mlcId)
}
```

- [ ] **4.4** Run: `npm test -- aisdk-provider` → PASS.

- [ ] **4.5** Commit: `feat(llm): AI SDK provider over WebLLM`.

---

## Task 5: Tool — detect_language (pure heuristic)

**Files:**
- Create: `lib/agent/tools/detect-language.ts`, `tests/unit/detect-language.test.ts`

- [ ] **5.1** Write test:
```ts
import { describe, it, expect } from 'vitest'
import { detectLanguageImpl } from '@/lib/agent/tools/detect-language'

describe('detect_language', () => {
  it('detects english', () => expect(detectLanguageImpl('hello there friend')).toBe('en'))
  it('detects mandarin', () => expect(detectLanguageImpl('你好朋友')).toBe('zh'))
  it('detects malay by stopwords', () => expect(detectLanguageImpl('saya nak makan sekarang')).toBe('ms'))
  it('returns mixed for mixed', () => expect(detectLanguageImpl('lol 你好 sekarang')).toBe('mixed'))
})
```

- [ ] **5.2** Create `lib/agent/tools/detect-language.ts`:
```ts
import { tool } from 'ai'
import { z } from 'zod'

const MS_STOPWORDS = ['saya', 'nak', 'tak', 'tidak', 'sekarang', 'awak', 'kita', 'kami', 'lah', 'kah', 'sangat', 'macam']
type Lang = 'en' | 'ms' | 'zh' | 'mixed'

export function detectLanguageImpl(text: string): Lang {
  const hasCJK = /[一-鿿]/.test(text)
  const tokens = text.toLowerCase().split(/\W+/).filter(Boolean)
  const msHits = tokens.filter((t) => MS_STOPWORDS.includes(t)).length
  const hasMS = msHits >= 1
  const hasEN = /[a-z]/i.test(text) && !hasMS
  const flags = [hasCJK, hasMS, hasEN].filter(Boolean).length
  if (flags > 1) return 'mixed'
  if (hasCJK) return 'zh'
  if (hasMS) return 'ms'
  return 'en'
}

export const detectLanguage = tool({
  description: 'Detect the dominant language of a string. Returns "en", "ms", "zh", or "mixed".',
  inputSchema: z.object({ text: z.string().min(1) }),
  execute: async ({ text }) => ({ language: detectLanguageImpl(text) }),
})
```

- [ ] **5.3** Run + PASS. Commit: `feat(agent): detect_language tool`.

---

## Task 6: Tools — calendar (lookup + create)

**Files:**
- Create: `lib/calendar/store.ts`, `lib/agent/tools/calendar.ts`, `tests/unit/calendar.test.ts`

- [ ] **6.1** Test:
```ts
import { describe, it, expect, beforeEach } from 'vitest'
import { listEvents, addEvent, clearAll } from '@/lib/calendar/store'

describe('calendar store', () => {
  beforeEach(() => clearAll())
  it('add + list', () => {
    addEvent({ title: 'A', start: '2026-05-20T10:00:00Z', end: '2026-05-20T11:00:00Z' })
    expect(listEvents().length).toBe(1)
  })
  it('filter by range', () => {
    addEvent({ title: 'In', start: '2026-05-20T10:00:00Z', end: '2026-05-20T11:00:00Z' })
    addEvent({ title: 'Out', start: '2026-06-20T10:00:00Z', end: '2026-06-20T11:00:00Z' })
    expect(listEvents('2026-05-19', '2026-05-21').map((e) => e.title)).toEqual(['In'])
  })
})
```

- [ ] **6.2** Create `lib/calendar/store.ts`:
```ts
export interface CalendarEvent { id: string; title: string; start: string; end: string }
const KEY = 'chatnow.calendar'

function read(): CalendarEvent[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}
function write(events: CalendarEvent[]) { localStorage.setItem(KEY, JSON.stringify(events)) }

export function listEvents(startISO?: string, endISO?: string): CalendarEvent[] {
  const all = read()
  if (!startISO || !endISO) return all
  const s = new Date(startISO).getTime(), e = new Date(endISO).getTime()
  return all.filter((ev) => new Date(ev.start).getTime() <= e && new Date(ev.end).getTime() >= s)
}

export function addEvent(ev: Omit<CalendarEvent, 'id'>): CalendarEvent {
  const full: CalendarEvent = { id: crypto.randomUUID(), ...ev }
  write([...read(), full])
  return full
}

export function removeEvent(id: string) { write(read().filter((e) => e.id !== id)) }
export function clearAll() { localStorage.removeItem(KEY) }
```

- [ ] **6.3** Create `lib/agent/tools/calendar.ts`:
```ts
import { tool } from 'ai'
import { z } from 'zod'
import { listEvents, addEvent } from '@/lib/calendar/store'

export const lookupCalendar = tool({
  description: 'List the user’s calendar events between two ISO timestamps.',
  inputSchema: z.object({
    startISO: z.string().describe('ISO 8601 start of range'),
    endISO: z.string().describe('ISO 8601 end of range'),
  }),
  execute: async ({ startISO, endISO }) => ({ events: listEvents(startISO, endISO) }),
})

export const createEvent = tool({
  description: 'Create a calendar event on the user’s local calendar.',
  inputSchema: z.object({
    title: z.string().min(1),
    startISO: z.string(),
    endISO: z.string(),
  }),
  execute: async ({ title, startISO, endISO }) =>
    ({ event: addEvent({ title, start: startISO, end: endISO }) }),
})
```

- [ ] **6.4** Run tests → PASS. Commit: `feat(agent): calendar store + tools`.

---

## Task 7: Tools that wrap LLM calls — summarize_history, pick_tone, generate_replies

**Files:**
- Create: `lib/agent/tools/summarize-history.ts`, `lib/agent/tools/pick-tone.ts`, `lib/agent/tools/generate-replies.ts`

- [ ] **7.1** `summarize-history.ts`:
```ts
import { tool, generateText } from 'ai'
import { z } from 'zod'
import { webllm } from '@/lib/llm/aisdk-provider'

export const summarizeHistory = tool({
  description: 'Summarize the recent chat history in one sentence.',
  inputSchema: z.object({
    messages: z.array(z.object({ speaker: z.string(), text: z.string() })).min(1),
  }),
  execute: async ({ messages }) => {
    const transcript = messages.map((m) => `${m.speaker}: ${m.text}`).join('\n')
    const { text } = await generateText({
      model: webllm('base'),
      prompt: `Summarize this chat in one short sentence:\n${transcript}\n\nSummary:`,
    })
    return { summary: text.trim() }
  },
})
```

- [ ] **7.2** `pick-tone.ts`:
```ts
import { tool, generateObject } from 'ai'
import { z } from 'zod'
import { webllm } from '@/lib/llm/aisdk-provider'

const Tone = z.enum(['casual', 'formal', 'playful', 'apologetic'])

export const pickTone = tool({
  description: 'Pick the best reply tone for the current chat history.',
  inputSchema: z.object({
    history: z.array(z.object({ speaker: z.string(), text: z.string() })).min(1),
  }),
  execute: async ({ history }) => {
    const { object } = await generateObject({
      model: webllm('base'),
      schema: z.object({ tone: Tone }),
      prompt: `Recent messages:\n${history.map((m) => `${m.speaker}: ${m.text}`).join('\n')}\n\nWhich tone best fits the reply?`,
    })
    return object
  },
})
```

- [ ] **7.3** `generate-replies.ts`:
```ts
import { tool, generateObject } from 'ai'
import { z } from 'zod'
import { webllm } from '@/lib/llm/aisdk-provider'
import { getActiveModel } from '@/lib/llm/engine'
import type { ModelId } from '@/lib/llm/registry'

export const generateReplies = tool({
  description: 'Produce exactly 3 short reply candidates (under 15 words each).',
  inputSchema: z.object({
    history: z.array(z.object({ speaker: z.string(), text: z.string() })).min(1),
    replyAs: z.string(),
    tone: z.string().default('casual'),
  }),
  execute: async ({ history, replyAs, tone }) => {
    // Prefer the finetuned model for the final reply if loaded.
    const active = (getActiveModel() ?? 'base') as ModelId
    const { object } = await generateObject({
      model: webllm(active),
      schema: z.object({ replies: z.array(z.string()).length(3) }),
      prompt:
        `You are ${replyAs} writing a quick reply. Tone: ${tone}. ` +
        `Each reply: under 15 words, natural, varied.\n\n` +
        `Conversation:\n${history.map((m) => `${m.speaker}: ${m.text}`).join('\n')}\n\n` +
        `Return JSON: { "replies": [r1, r2, r3] }.`,
    })
    return object
  },
})
```

- [ ] **7.4** Commit: `feat(agent): summarize/tone/generate tools`.

---

## Task 8: Agent runner

**Files:**
- Create: `lib/agent/index.ts`, `tests/unit/agent.test.ts`

- [ ] **8.1** Smoke test (mocks `streamText`):
```ts
import { describe, it, expect, vi } from 'vitest'

const fakeText = vi.fn(async () => ({ text: '{"replies":["a","b","c"]}', toolResults: [] }))
vi.mock('ai', async (orig) => ({ ...(await orig()), generateText: fakeText }))

vi.mock('@/lib/llm/engine', () => ({ getActiveModel: () => 'base', openAIChat: vi.fn() }))

import { runAgent } from '@/lib/agent'

describe('runAgent', () => {
  it('returns 3 replies for purpose=suggest', async () => {
    const out = await runAgent({
      purpose: 'suggest',
      replyAs: 'Zi',
      messages: [{ speaker: 'Hao', text: 'lunch?' }],
    })
    expect(out.kind).toBe('suggest')
    if (out.kind === 'suggest') expect(out.replies.length).toBe(3)
  })
})
```

- [ ] **8.2** Create `lib/agent/index.ts`:
```ts
import { generateText, stepCountIs } from 'ai'
import { webllm } from '@/lib/llm/aisdk-provider'
import { detectLanguage } from './tools/detect-language'
import { summarizeHistory } from './tools/summarize-history'
import { pickTone } from './tools/pick-tone'
import { lookupCalendar, createEvent } from './tools/calendar'
import { generateReplies } from './tools/generate-replies'

export type ChatTurn = { speaker: string; text: string }

export type AgentInput =
  | { purpose: 'suggest'; messages: ChatTurn[]; replyAs: string }
  | { purpose: 'slash:summarize'; messages: ChatTurn[] }
  | { purpose: 'slash:translate'; messages: ChatTurn[]; targetLang: string }
  | { purpose: 'slash:tone'; draft: string; style: string }
  | { purpose: 'slash:calendar' }

export type AgentOutput =
  | { kind: 'suggest'; replies: string[] }
  | { kind: 'text'; text: string }
  | { kind: 'calendar' }

const SYSTEM = {
  suggest: (replyAs: string) =>
    `You are an assistant generating quick reply suggestions for ${replyAs}. ` +
    `Use tools to detect language, pick tone, optionally consult the calendar, then call generate_replies as the final step.`,
  summarize: 'You summarize chats. Call summarize_history once, return the result.',
  translate: (lang: string) =>
    `You translate text. First call detect_language, then translate the last message to ${lang}.`,
  tone: (style: string) => `Rewrite the user's draft in a ${style} tone. Reply with only the rewritten text.`,
}

export async function runAgent(input: AgentInput): Promise<AgentOutput> {
  switch (input.purpose) {
    case 'suggest': {
      const { text, toolResults } = await generateText({
        model: webllm('base'),
        system: SYSTEM.suggest(input.replyAs),
        prompt: JSON.stringify({ history: input.messages, replyAs: input.replyAs }),
        tools: {
          detect_language: detectLanguage,
          summarize_history: summarizeHistory,
          pick_tone: pickTone,
          lookup_calendar: lookupCalendar,
          generate_replies: generateReplies,
        },
        stopWhen: stepCountIs(5),
      })
      const last = toolResults.findLast?.((t: any) => t.toolName === 'generate_replies')
      const replies: string[] | undefined =
        (last?.output as any)?.replies ??
        (() => { try { return JSON.parse(text).replies } catch { return undefined } })()
      return { kind: 'suggest', replies: replies ?? ['Sure', 'OK', 'Talk later'] }
    }
    case 'slash:summarize': {
      const { text } = await generateText({
        model: webllm('base'),
        system: SYSTEM.summarize,
        prompt: JSON.stringify({ messages: input.messages }),
        tools: { summarize_history: summarizeHistory },
        stopWhen: stepCountIs(2),
      })
      return { kind: 'text', text: text.trim() }
    }
    case 'slash:translate': {
      const last = input.messages.at(-1)?.text ?? ''
      const { text } = await generateText({
        model: webllm('base'),
        system: SYSTEM.translate(input.targetLang),
        prompt: `Translate to ${input.targetLang}:\n${last}`,
        tools: { detect_language: detectLanguage },
        stopWhen: stepCountIs(2),
      })
      return { kind: 'text', text: text.trim() }
    }
    case 'slash:tone': {
      const { text } = await generateText({
        model: webllm('base'),
        system: SYSTEM.tone(input.style),
        prompt: input.draft,
        stopWhen: stepCountIs(1),
      })
      return { kind: 'text', text: text.trim() }
    }
    case 'slash:calendar':
      // No LLM needed — UI reads calendar store directly.
      return { kind: 'calendar' }
  }
}
```

- [ ] **8.3** Run unit test → PASS. Commit: `feat(agent): runAgent dispatcher`.

---

## Task 9: Slash command parser + router

**Files:**
- Create: `lib/slash/parse.ts`, `lib/slash/router.ts`, `tests/unit/slash.test.ts`

- [ ] **9.1** Test:
```ts
import { describe, it, expect } from 'vitest'
import { parseSlash } from '@/lib/slash/parse'

describe('parseSlash', () => {
  it('summarize', () => expect(parseSlash('/summarize')).toEqual({ cmd: 'summarize' }))
  it('translate', () => expect(parseSlash('/translate en')).toEqual({ cmd: 'translate', arg: 'en' }))
  it('tone with text', () =>
    expect(parseSlash('/tone formal hello there')).toEqual({ cmd: 'tone', arg: 'formal', rest: 'hello there' }))
  it('calendar', () => expect(parseSlash('/calendar')).toEqual({ cmd: 'calendar' }))
  it('non-slash → null', () => expect(parseSlash('hi')).toBeNull())
  it('unknown slash → unknown', () => expect(parseSlash('/foo')).toEqual({ cmd: 'unknown', arg: 'foo' }))
})
```

- [ ] **9.2** Create `lib/slash/parse.ts`:
```ts
export type Slash =
  | { cmd: 'summarize' }
  | { cmd: 'translate'; arg: string }
  | { cmd: 'tone'; arg: string; rest: string }
  | { cmd: 'calendar' }
  | { cmd: 'unknown'; arg: string }

export function parseSlash(text: string): Slash | null {
  const m = text.trim().match(/^\/(\w+)(?:\s+(.*))?$/)
  if (!m) return null
  const [, cmd, tail = ''] = m
  switch (cmd) {
    case 'summarize': return { cmd: 'summarize' }
    case 'translate': return { cmd: 'translate', arg: tail.trim() || 'en' }
    case 'tone': {
      const [style, ...rest] = tail.split(/\s+/)
      return { cmd: 'tone', arg: style || 'casual', rest: rest.join(' ') }
    }
    case 'calendar': return { cmd: 'calendar' }
    default: return { cmd: 'unknown', arg: cmd }
  }
}
```

- [ ] **9.3** Create `lib/slash/router.ts`:
```ts
import { Slash } from './parse'
import { runAgent, ChatTurn } from '@/lib/agent'
import { listEvents } from '@/lib/calendar/store'

export interface EphemeralBubble {
  id: string
  kind: 'text' | 'calendar' | 'error'
  body: string
  createdAt: string
}

export async function routeSlash(s: Slash, ctx: { messages: ChatTurn[] }): Promise<EphemeralBubble> {
  const id = crypto.randomUUID()
  const createdAt = new Date().toISOString()
  try {
    switch (s.cmd) {
      case 'summarize': {
        const out = await runAgent({ purpose: 'slash:summarize', messages: ctx.messages })
        return { id, kind: 'text', body: out.kind === 'text' ? out.text : '', createdAt }
      }
      case 'translate': {
        const out = await runAgent({ purpose: 'slash:translate', messages: ctx.messages, targetLang: s.arg })
        return { id, kind: 'text', body: out.kind === 'text' ? out.text : '', createdAt }
      }
      case 'tone': {
        const out = await runAgent({ purpose: 'slash:tone', draft: s.rest, style: s.arg })
        return { id, kind: 'text', body: out.kind === 'text' ? out.text : '', createdAt }
      }
      case 'calendar': {
        const events = listEvents()
        const body = events.length
          ? events.map((e) => `• ${e.title} — ${new Date(e.start).toLocaleString()}`).join('\n')
          : '(no events)'
        return { id, kind: 'calendar', body, createdAt }
      }
      case 'unknown':
        return { id, kind: 'error', body: `Unknown command: /${s.arg}`, createdAt }
    }
  } catch (err: any) {
    return { id, kind: 'error', body: `Slash command failed: ${err.message ?? err}`, createdAt }
  }
}
```

- [ ] **9.4** Run + PASS. Commit: `feat(slash): parser + router`.

---

## Task 10: Ephemeral bubble component

**Files:**
- Create: `components/EphemeralBubble.tsx`

- [ ] **10.1** Create:
```tsx
'use client'
import { EphemeralBubble as Payload } from '@/lib/slash/router'

export default function EphemeralBubble({ b }: { b: Payload }) {
  return (
    <div className="my-2 mx-auto max-w-md rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900 shadow-sm">
      <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700 mb-1">
        <span>🔒</span> only visible to you
      </div>
      <pre className="whitespace-pre-wrap font-sans">{b.body}</pre>
    </div>
  )
}
```

- [ ] **10.2** Commit: `feat(ui): ephemeral bubble component`.

---

## Task 11: Suggestion bar rewrite + hook

**Files:**
- Modify: `components/ChatNowSuggestions.tsx`
- Create: `lib/hooks/useAgentSuggestions.ts`

- [ ] **11.1** Create `lib/hooks/useAgentSuggestions.ts`:
```ts
'use client'
import { useEffect, useRef, useState } from 'react'
import { runAgent, ChatTurn } from '@/lib/agent'
import { getActiveModel } from '@/lib/llm/engine'

export function useAgentSuggestions(messages: ChatTurn[], replyAs: string) {
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const key = JSON.stringify(messages.slice(-3))
  const lastKey = useRef('')

  useEffect(() => {
    if (!messages.length) return
    if (!getActiveModel()) { setError('No model loaded'); return }
    if (key === lastKey.current) return
    lastKey.current = key
    let cancelled = false
    setLoading(true); setError(null)
    runAgent({ purpose: 'suggest', messages, replyAs })
      .then((o) => { if (!cancelled && o.kind === 'suggest') setSuggestions(o.replies) })
      .catch((e) => { if (!cancelled) setError(e.message ?? String(e)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [key, replyAs, messages])

  return { suggestions, loading, error }
}
```

- [ ] **11.2** Replace `components/ChatNowSuggestions.tsx`:
```tsx
'use client'
import Link from 'next/link'
import { useAgentSuggestions } from '@/lib/hooks/useAgentSuggestions'
import { ChatTurn } from '@/lib/agent'

interface Props {
  messages: ChatTurn[]
  replyAs: string
  onSelect: (text: string) => void
}

export default function ChatNowSuggestions({ messages, replyAs, onSelect }: Props) {
  const { suggestions, loading, error } = useAgentSuggestions(messages, replyAs)

  if (error === 'No model loaded') {
    return (
      <div className="text-xs text-gray-500 mb-2">
        No AI model loaded. <Link href="/settings/models" className="text-primary underline">Open settings</Link>
      </div>
    )
  }
  if (loading) {
    return (
      <div className="flex gap-2 mb-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-7 w-24 rounded-full bg-gray-100 animate-pulse" />
        ))}
      </div>
    )
  }
  return (
    <div className="flex gap-2 mb-2 flex-wrap">
      {suggestions.map((s) => (
        <button key={s} onClick={() => onSelect(s)}
          className="px-3 py-1.5 text-sm bg-blue-50 text-primary border border-primary/20 rounded-full hover:bg-blue-100 transition-colors duration-150 cursor-pointer">
          {s}
        </button>
      ))}
    </div>
  )
}
```

- [ ] **11.3** Commit: `feat(ui): agent-powered suggestion bar`.

---

## Task 12: Wire slash + ephemeral bubbles into chat page

**Files:**
- Modify: `app/chat/[userId]/page.tsx`

- [ ] **12.1** In `sendMessage`, before the optimistic insert block, intercept slash commands:
```ts
// At top of file imports:
import { parseSlash } from '@/lib/slash/parse'
import { routeSlash } from '@/lib/slash/router'
import EphemeralBubble from '@/components/EphemeralBubble'
import type { EphemeralBubble as EBubble } from '@/lib/slash/router'
import type { ChatTurn } from '@/lib/agent'

// New state alongside the others:
const [ephemerals, setEphemerals] = useState<EBubble[]>([])
```

- [ ] **12.2** Replace `sendMessage` body's first lines so the slash branch returns early:
```ts
async function sendMessage() {
  if (!inputText.trim() || !currentUser || sending) return
  const content = inputText.trim()

  const slash = parseSlash(content)
  if (slash) {
    setInputText('')
    const turns: ChatTurn[] = messages.map((m) => ({
      speaker: m.sender_id === currentUser.id ? currentUser.username : contact!.username,
      text: m.content,
    }))
    const bubble = await routeSlash(slash, { messages: turns })
    // /tone replaces the draft instead of rendering a bubble.
    if (slash.cmd === 'tone' && bubble.kind === 'text') {
      setInputText(bubble.body); return
    }
    setEphemerals((prev) => [...prev, bubble])
    return
  }

  setSending(true); setShowSuggestions(false); setInputText('')
  // ... existing optimistic insert + supabase code unchanged ...
}
```

- [ ] **12.3** In the messages-area JSX, after the date-grouped map and before the scroll anchor, render ephemerals inline (chronologically appended at the end):
```tsx
{ephemerals.map((b) => <EphemeralBubble key={b.id} b={b} />)}
```

- [ ] **12.4** Pass new props to `<ChatNowSuggestions>`:
```tsx
{showSuggestions && (
  <ChatNowSuggestions
    messages={messages.map((m) => ({
      speaker: m.sender_id === currentUser.id ? currentUser.username : contact.username,
      text: m.content,
    }))}
    replyAs={currentUser.username}
    onSelect={(text) => setInputText(text)}
  />
)}
```

- [ ] **12.5** `npm run build` to confirm types compile. Commit: `feat(chat): slash commands + ephemeral bubbles`.

---

## Task 13: Settings shell + model status badge

**Files:**
- Create: `app/settings/layout.tsx`, `app/settings/page.tsx`, `components/ModelStatusBadge.tsx`

- [ ] **13.1** `app/settings/layout.tsx`:
```tsx
import Link from 'next/link'
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full">
      <aside className="w-56 bg-white border-r border-gray-100 p-4 text-sm">
        <Link href="/chat" className="block mb-4 text-gray-500">← Back to chat</Link>
        <h2 className="font-semibold mb-2">Settings</h2>
        <nav className="flex flex-col gap-1">
          <Link href="/settings/models" className="px-2 py-1 rounded hover:bg-gray-50">Models</Link>
          <Link href="/settings/calendar" className="px-2 py-1 rounded hover:bg-gray-50">Calendar</Link>
        </nav>
      </aside>
      <main className="flex-1 p-6 overflow-auto">{children}</main>
    </div>
  )
}
```

- [ ] **13.2** `app/settings/page.tsx`: simple redirect to `/settings/models`:
```tsx
import { redirect } from 'next/navigation'
export default function Page() { redirect('/settings/models') }
```

- [ ] **13.3** `components/ModelStatusBadge.tsx`:
```tsx
'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { getActiveModel, getStatus } from '@/lib/llm/engine'

export default function ModelStatusBadge() {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const i = setInterval(() => setTick((t) => t + 1), 1000)
    return () => clearInterval(i)
  }, [])
  const active = getActiveModel()
  const status = active ? getStatus(active) : 'not-downloaded'
  const color = status === 'ready' ? 'bg-green-100 text-green-700' :
                status === 'downloading' ? 'bg-amber-100 text-amber-700' :
                'bg-gray-100 text-gray-600'
  return (
    <Link href="/settings/models" className={`text-xs px-2 py-0.5 rounded-full ${color}`} title={`status: ${status}`}>
      🔒 {active ? `local: ${active}` : 'no model'}
    </Link>
  )
}
```

- [ ] **13.4** Add the badge to the chat header in `app/chat/[userId]/page.tsx` (right-aligned within header div):
```tsx
import ModelStatusBadge from '@/components/ModelStatusBadge'
// inside header, after the contact info block:
<div className="ml-auto"><ModelStatusBadge /></div>
```

- [ ] **13.5** Commit: `feat(settings): shell + model status badge`.

---

## Task 14: Settings — Models page

**Files:**
- Create: `app/settings/models/page.tsx`

- [ ] **14.1** Create:
```tsx
'use client'
import { useEffect, useState } from 'react'
import { MODELS, modelIds, ModelId } from '@/lib/llm/registry'
import { loadModel, deleteModel, getStatus, getActiveModel, setActiveModel } from '@/lib/llm/engine'
import type { InitProgressReport } from '@mlc-ai/web-llm'

export default function ModelsPage() {
  const [progress, setProgress] = useState<Record<ModelId, InitProgressReport | null>>({ base: null, finetuned: null })
  const [active, setActive] = useState<ModelId | null>(null)
  const [busy, setBusy] = useState<ModelId | null>(null)

  useEffect(() => { setActive(getActiveModel()) }, [])

  async function onDownload(id: ModelId) {
    setBusy(id)
    try {
      await loadModel(id, (p) => setProgress((prev) => ({ ...prev, [id]: p })))
      setActive(id)
    } finally { setBusy(null) }
  }
  async function onUse(id: ModelId) {
    setBusy(id)
    try { await setActiveModel(id, (p) => setProgress((prev) => ({ ...prev, [id]: p }))); setActive(id) }
    finally { setBusy(null) }
  }
  async function onRemove(id: ModelId) {
    if (!confirm(`Remove ${MODELS[id].label} from browser? (~${MODELS[id].sizeMB}MB)`)) return
    setBusy(id)
    try { await deleteModel(id); if (active === id) setActive(null); setProgress((p) => ({ ...p, [id]: null })) }
    finally { setBusy(null) }
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-xl font-semibold mb-1">AI models</h1>
      <p className="text-sm text-gray-600 mb-6">
        Models run entirely in your browser via WebGPU. Nothing leaves your device.
      </p>
      <div className="space-y-4">
        {modelIds.map((id) => {
          const m = MODELS[id]
          const status = getStatus(id)
          const p = progress[id]
          const isActive = active === id
          return (
            <div key={id} className="border rounded-lg p-4 bg-white">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="font-medium">{m.label} {isActive && <span className="text-xs text-green-700 ml-2">(active)</span>}</div>
                  <div className="text-xs text-gray-500">~{m.sizeMB} MB · status: {status}</div>
                  {p && <div className="text-xs text-amber-700 mt-1">{p.text}</div>}
                </div>
                <div className="flex gap-2">
                  {status !== 'ready' && (
                    <button disabled={busy === id} onClick={() => onDownload(id)}
                      className="px-3 py-1.5 text-sm rounded bg-primary text-white disabled:opacity-50">
                      {busy === id ? 'Downloading…' : 'Download'}
                    </button>
                  )}
                  {status === 'ready' && !isActive && (
                    <button onClick={() => onUse(id)} className="px-3 py-1.5 text-sm rounded border">Use</button>
                  )}
                  <button disabled={busy === id} onClick={() => onRemove(id)}
                    className="px-3 py-1.5 text-sm rounded border border-red-200 text-red-600 disabled:opacity-50">
                    Remove
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
```

- [ ] **14.2** Commit: `feat(settings): model download/use/remove UI`.

---

## Task 15: Settings — Calendar page

**Files:**
- Create: `app/settings/calendar/page.tsx`

- [ ] **15.1** Create:
```tsx
'use client'
import { useEffect, useState } from 'react'
import { CalendarEvent, listEvents, addEvent, removeEvent } from '@/lib/calendar/store'

const SEED: Omit<CalendarEvent, 'id'>[] = [
  { title: 'Team standup', start: new Date(Date.now() + 86400e3).toISOString(), end: new Date(Date.now() + 86400e3 + 1800e3).toISOString() },
  { title: 'Lunch w/ Hao Wen', start: new Date(Date.now() + 2 * 86400e3).toISOString(), end: new Date(Date.now() + 2 * 86400e3 + 3600e3).toISOString() },
  { title: 'Gym', start: new Date(Date.now() + 3 * 86400e3).toISOString(), end: new Date(Date.now() + 3 * 86400e3 + 3600e3).toISOString() },
]

export default function CalendarPage() {
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [form, setForm] = useState({ title: '', start: '', end: '' })

  function refresh() { setEvents(listEvents()) }

  useEffect(() => {
    const existing = listEvents()
    if (existing.length === 0) SEED.forEach(addEvent)
    refresh()
  }, [])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title || !form.start || !form.end) return
    addEvent({ title: form.title, start: new Date(form.start).toISOString(), end: new Date(form.end).toISOString() })
    setForm({ title: '', start: '', end: '' }); refresh()
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-xl font-semibold mb-1">Fake calendar</h1>
      <p className="text-sm text-gray-600 mb-6">Demo data the AI agent can read via tools. Stored in localStorage; not synced.</p>
      <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-4 gap-2 mb-6">
        <input className="border rounded px-2 py-1 sm:col-span-2" placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <input className="border rounded px-2 py-1" type="datetime-local" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
        <input className="border rounded px-2 py-1" type="datetime-local" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
        <button className="sm:col-span-4 bg-primary text-white rounded px-3 py-1.5 text-sm">Add event</button>
      </form>
      <ul className="space-y-2">
        {events.map((ev) => (
          <li key={ev.id} className="flex items-center justify-between border rounded p-2 bg-white">
            <div>
              <div className="font-medium text-sm">{ev.title}</div>
              <div className="text-xs text-gray-500">{new Date(ev.start).toLocaleString()} → {new Date(ev.end).toLocaleString()}</div>
            </div>
            <button onClick={() => { removeEvent(ev.id); refresh() }} className="text-red-600 text-sm">Remove</button>
          </li>
        ))}
      </ul>
    </div>
  )
}
```

- [ ] **15.2** Commit: `feat(settings): fake calendar CRUD`.

---

## Task 16: Next config — let WebLLM run in the browser bundle

**Files:**
- Modify: `next.config.mjs`

- [ ] **16.1** Replace contents with:
```js
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  webpack: (config) => {
    // WebLLM dynamic imports of Node-only stuff.
    config.resolve.fallback = { ...config.resolve.fallback, fs: false, path: false, perf_hooks: false }
    return config
  },
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        // Required for WebGPU + cross-origin isolation when WebLLM uses SharedArrayBuffer.
        { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
      ],
    }]
  },
}
export default nextConfig
```

- [ ] **16.2** `npm run build` must succeed.

- [ ] **16.3** Commit: `chore(next): webpack fallbacks + COOP/COEP headers for WebGPU`.

---

## Task 17: Delete FastAPI runtime

**Files:**
- Delete: `backend/api/main.py`, empty dir
- Modify: `backend/requirements.txt`
- Modify: `README.md` (strip FastAPI usage section)

- [ ] **17.1** `git rm backend/api/main.py && rmdir backend/api`.

- [ ] **17.2** Edit `backend/requirements.txt` — remove `fastapi`, `uvicorn`, `pydantic`; keep `mlx`, `mlx-lm` (training still uses them).

- [ ] **17.3** README: remove all mentions of `uvicorn`, `/suggest/*` endpoints, port 8000; replace with one-line "Inference runs in the browser via WebLLM — see `lib/llm/`. Training still uses Python — see `backend/finetune/`."

- [ ] **17.4** Commit: `chore: delete FastAPI server (replaced by in-browser WebLLM)`.

---

## Task 18: Playwright smoke E2E (WebGPU absent → graceful banner)

**Files:**
- Create: `tests/e2e/no-webgpu.spec.ts`, `tests/e2e/slash.spec.ts`

- [ ] **18.1** `no-webgpu.spec.ts`:
```ts
import { test, expect } from '@playwright/test'

test('settings/models shows download buttons even without WebGPU', async ({ page }) => {
  await page.goto('/settings/models')
  await expect(page.getByRole('heading', { name: 'AI models' })).toBeVisible()
  await expect(page.getByText('Qwen3-1.7B (base)')).toBeVisible()
  await expect(page.getByText('Qwen3-1.7B (fine-tuned)')).toBeVisible()
})
```

- [ ] **18.2** `slash.spec.ts`:
```ts
import { test, expect } from '@playwright/test'

test('slash command renders ephemeral bubble, no Supabase write', async ({ page }) => {
  // Bypass login by setting sessionStorage; pick any preset user UUID + matching contact.
  await page.addInitScript(() => {
    sessionStorage.setItem('chatnow_user', JSON.stringify({
      id: '00000000-0000-0000-0000-000000000001',
      username: 'Zi Yang', is_online: true, last_seen: new Date().toISOString(), created_at: new Date().toISOString(),
    }))
  })
  await page.goto('/chat/00000000-0000-0000-0000-000000000002')
  const input = page.getByPlaceholder('Type a message...')
  await input.fill('/calendar')
  await page.keyboard.press('Enter')
  await expect(page.getByText('only visible to you')).toBeVisible({ timeout: 5000 })
})
```

- [ ] **18.3** Run `npm run e2e` — at least `no-webgpu.spec.ts` must pass without Supabase configured.

- [ ] **18.4** Commit: `test(e2e): smoke for settings + slash`.

---

## Task 19: Smoke-test base-model end-to-end manually + capture screenshot

- [ ] **19.1** `npm run dev` and open `http://localhost:3000/settings/models` in Chrome 124+ (WebGPU enabled).
- [ ] **19.2** Click **Download** on the base card. Confirm progress bar fills, status flips to "ready".
- [ ] **19.3** Open `/chat/<other-user-id>` in two windows, send a message from window B. Confirm three suggestion pills appear in window A within ~10s.
- [ ] **19.4** In window A, type `/calendar` → confirm ephemeral bubble appears. Verify Supabase `messages` table has no row for that text.
- [ ] **19.5** Type `/translate ms`, `/tone formal hello`, `/summarize` — confirm bubbles render or input draft is replaced (for `/tone`).
- [ ] **19.6** Hit **Remove** on the base card; confirm browser IndexedDB no longer contains the model. (DevTools → Application → IndexedDB → `webllm/model`.)
- [ ] **19.7** Save screenshot of `/settings/models` + chat + ephemeral bubble into `docs/superpowers/screenshots/` and commit.

---

## Self-review checklist (run before completion)

- [ ] No `TBD`, `TODO`, "implement later" anywhere in the plan.
- [ ] Every spec section (3.1–3.8, 4, 5, 6, 7, 8, 9) has at least one task.
- [ ] Task 5–7 tool names (`detect_language`, `summarize_history`, `pick_tone`, `lookup_calendar`, `create_event`, `generate_replies`) match agent dispatcher (Task 8) exactly.
- [ ] Slash command set (`/summarize`, `/translate`, `/tone`, `/calendar`) matches design Section 3.5 exactly.
- [ ] Training pipeline NOT in this plan — see Plan B.
