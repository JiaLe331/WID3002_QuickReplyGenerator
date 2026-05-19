import { generateText } from 'ai'
import { webllm } from '@/lib/llm/aisdk-provider'
import { detectLanguageImpl } from './tools/detect-language'
import { listEvents, addEvent } from '@/lib/calendar/store'

export type ChatTurn = { speaker: string; text: string }

export type AgentInput =
  | { purpose: 'suggest'; messages: ChatTurn[]; replyAs: string }
  | { purpose: 'slash:summarize'; messages: ChatTurn[] }
  | { purpose: 'slash:translate'; messages: ChatTurn[]; targetLang: string }
  | { purpose: 'slash:tone'; draft: string; style: string }
  | { purpose: 'slash:calendar' }

export type AgentOutput =
  | { kind: 'suggest'; replies: string[]; trace: string[] }
  | { kind: 'text'; text: string }
  | { kind: 'calendar' }

// ---------------------------------------------------------------------------
// JSON parsing helpers
// ---------------------------------------------------------------------------

function stripFences(s: string): string {
  return s.replace(/^\s*```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
}

function tryParseReplies(text: string): string[] | undefined {
  const cleaned = stripFences(text)
  // Try plain JSON first.
  try {
    const obj = JSON.parse(cleaned)
    if (Array.isArray(obj?.replies)) return obj.replies.slice(0, 3).map(String)
    if (Array.isArray(obj)) return obj.slice(0, 3).map(String)
  } catch {
    /* not JSON — try regex */
  }
  // Fallback: pull "1. ..." / "- ..." / quoted strings out of free-form text.
  const numbered = [...cleaned.matchAll(/^\s*\d+[.)]\s*(.+?)\s*$/gm)].map((m) => m[1])
  if (numbered.length >= 3) return numbered.slice(0, 3)
  const dashed = [...cleaned.matchAll(/^\s*[-*]\s*(.+?)\s*$/gm)].map((m) => m[1])
  if (dashed.length >= 3) return dashed.slice(0, 3)
  const quoted = [...cleaned.matchAll(/"([^"]{2,80})"/g)].map((m) => m[1])
  if (quoted.length >= 3) return quoted.slice(0, 3)
  return undefined
}

function fallbackReplies(): string[] {
  return ['Sure', 'OK', 'Talk later']
}

// ---------------------------------------------------------------------------
// suggest pipeline — multi-step, no native tool calls
// ---------------------------------------------------------------------------

async function summarizeIfLong(messages: ChatTurn[]): Promise<ChatTurn[]> {
  if (messages.length <= 10) return messages
  console.log('[runAgent] history > 10 turns — pre-summarizing older context')
  const older = messages.slice(0, messages.length - 4)
  const recent = messages.slice(-4)
  try {
    const transcript = older.map((m) => `${m.speaker}: ${m.text}`).join('\n')
    const { text } = await generateText({
      model: webllm('base'),
      prompt: `Summarize this chat in one short sentence:\n${transcript}\n\nSummary:`,
    })
    return [
      { speaker: 'system', text: `Earlier conversation summary: ${text.trim()}` },
      ...recent,
    ]
  } catch (err) {
    console.warn('[runAgent] pre-summary failed; using truncated tail', err)
    return recent
  }
}

function calendarSnippet(): string {
  const now = Date.now()
  const window = listEvents(
    new Date(now).toISOString(),
    new Date(now + 7 * 86_400_000).toISOString(),
  )
  if (!window.length) return '(no events scheduled in the next 7 days)'
  return window
    .slice(0, 5)
    .map((e) => `- ${e.title} — ${new Date(e.start).toLocaleString()}`)
    .join('\n')
}

async function runSuggest(input: {
  messages: ChatTurn[]
  replyAs: string
}): Promise<{ replies: string[]; trace: string[] }> {
  const trace: string[] = []
  const history = await summarizeIfLong(input.messages)

  // Step 1: language detection (pure JS).
  const lastIncoming = [...history].reverse().find((m) => m.speaker !== input.replyAs)?.text ?? ''
  const lang = detectLanguageImpl(lastIncoming || input.messages.at(-1)?.text || '')
  trace.push(`detect_language → ${lang}`)
  console.log('[runAgent suggest] step', trace.at(-1))

  // Step 2: calendar context (pure JS).
  const calendar = calendarSnippet()
  trace.push(`lookup_calendar → ${calendar.split('\n').length} events`)
  console.log('[runAgent suggest] step', trace.at(-1))

  // Step 3: single LLM call that does tone + reply generation in one shot.
  const system =
    `You are ${input.replyAs} writing a quick chat reply. ` +
    `Reply language: ${lang}. ` +
    `Be casual and natural. Each reply: under 15 words, varied in intent.\n\n` +
    `Your upcoming calendar (FYI, mention only if relevant):\n${calendar}\n\n` +
    `Return ONLY raw JSON in this exact shape (no prose, no markdown fences):\n` +
    `{"replies":["reply1","reply2","reply3"]}`
  const userPrompt =
    `Recent conversation:\n${history
      .map((m) => `${m.speaker}: ${m.text}`)
      .join('\n')}\n\nWhat are 3 short replies ${input.replyAs} could send next?`

  const { text } = await generateText({
    model: webllm('base'),
    system,
    prompt: userPrompt,
  })
  trace.push(`generate_replies → ${text.length} chars`)
  console.log('[runAgent suggest] raw output', text)

  const replies = tryParseReplies(text) ?? fallbackReplies()
  return { replies, trace }
}

// ---------------------------------------------------------------------------
// runAgent dispatcher
// ---------------------------------------------------------------------------

export async function runAgent(input: AgentInput): Promise<AgentOutput> {
  console.log('[runAgent] start', {
    purpose: input.purpose,
    ...('messages' in input ? { msgs: input.messages.length } : {}),
  })
  switch (input.purpose) {
    case 'suggest': {
      const out = await runSuggest({ messages: input.messages, replyAs: input.replyAs })
      console.log('[runAgent] suggest done', out)
      return { kind: 'suggest', replies: out.replies, trace: out.trace }
    }
    case 'slash:summarize': {
      const transcript = input.messages.map((m) => `${m.speaker}: ${m.text}`).join('\n')
      const { text } = await generateText({
        model: webllm('base'),
        prompt: `Summarize this chat in 1-2 short sentences:\n\n${transcript}\n\nSummary:`,
      })
      return { kind: 'text', text: text.trim() || '(no summary)' }
    }
    case 'slash:translate': {
      const last = input.messages.at(-1)?.text ?? ''
      const { text } = await generateText({
        model: webllm('base'),
        prompt:
          `Translate the following message to ${input.targetLang}. ` +
          `Reply with ONLY the translated text, no commentary.\n\nMessage:\n${last}`,
      })
      return { kind: 'text', text: text.trim() }
    }
    case 'slash:tone': {
      const { text } = await generateText({
        model: webllm('base'),
        prompt:
          `Rewrite the following message in a ${input.style} tone. ` +
          `Reply with ONLY the rewritten text — no commentary, no quotes.\n\nMessage:\n${input.draft}`,
      })
      return { kind: 'text', text: text.trim() }
    }
    case 'slash:calendar':
      return { kind: 'calendar' }
  }
}

// Re-export so the calendar page can pre-seed events programmatically.
export { addEvent, listEvents }
