import { generateText } from 'ai'
import { webllm } from '@/lib/llm/aisdk-provider'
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

function stripThinking(s: string): string {
  // Qwen3 emits <think>...</think> before the real answer. Drop it.
  return s.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
}

function stripFences(s: string): string {
  return s.replace(/^\s*```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
}

function tryParseReplies(text: string): string[] | undefined {
  const noThink = stripThinking(text)
  const cleaned = stripFences(noThink)

  // Prefer the LAST {"replies":[...]} JSON block in the output.
  const jsonMatches = [
    ...cleaned.matchAll(/\{[^{}]*"replies"\s*:\s*\[[\s\S]*?\][^{}]*\}/g),
  ]
  for (const m of jsonMatches.reverse()) {
    try {
      const obj = JSON.parse(m[0])
      if (Array.isArray(obj?.replies) && obj.replies.length >= 1) {
        return obj.replies.slice(0, 3).map(String)
      }
    } catch {
      /* keep trying */
    }
  }

  // Try whole-string parse as a top-level array.
  try {
    const obj = JSON.parse(cleaned)
    if (Array.isArray(obj?.replies)) return obj.replies.slice(0, 3).map(String)
    if (Array.isArray(obj)) return obj.slice(0, 3).map(String)
  } catch {
    /* fall through */
  }

  // Last resort: numbered / dashed / quoted lines from free-form text.
  const numbered = [...cleaned.matchAll(/^\s*\d+[.)]\s*(.+?)\s*$/gm)].map((m) => m[1])
  if (numbered.length >= 3) return numbered.slice(0, 3)
  const dashed = [...cleaned.matchAll(/^\s*[-*]\s*(.+?)\s*$/gm)].map((m) => m[1])
  if (dashed.length >= 3) return dashed.slice(0, 3)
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

function styleProfile(history: ChatTurn[], replyAs: string): string {
  // Pull the user's own recent messages — these are the writing-style examples.
  const own = history
    .filter((m) => m.speaker === replyAs)
    .slice(-6)
    .map((m) => m.text.trim())
    .filter(Boolean)
  if (own.length === 0) return '(no prior messages from this user — match the other speaker’s register)'
  // Quick signals the model can mirror.
  const avgLen = Math.round(own.reduce((s, t) => s + t.length, 0) / own.length)
  const usesEmoji = own.some((t) => /\p{Extended_Pictographic}/u.test(t))
  const usesLol = own.some((t) => /\b(lol|lmao|hehe|haha|wkwk)\b/i.test(t))
  const allLower = own.every((t) => t === t.toLowerCase())
  const usesEllipsis = own.some((t) => /\.\.\.|…/.test(t))
  const signals = [
    `avg length ${avgLen} chars`,
    allLower ? 'all-lowercase' : 'mixed case',
    usesEmoji ? 'uses emoji' : 'no emoji',
    usesLol ? 'uses laugh markers (lol/hehe/wkwk)' : 'no laugh markers',
    usesEllipsis ? 'uses ellipses' : 'no ellipses',
  ].join(', ')
  const samples = own.map((t) => `  • ${t}`).join('\n')
  return `Examples of how ${replyAs} writes:\n${samples}\nStyle signals: ${signals}`
}

async function runSuggest(input: {
  messages: ChatTurn[]
  replyAs: string
}): Promise<{ replies: string[]; trace: string[] }> {
  const trace: string[] = []
  const history = await summarizeIfLong(input.messages)

  // Step 1: calendar context (pure JS).
  const calendar = calendarSnippet()
  trace.push(`lookup_calendar → ${calendar.split('\n').length} events`)
  console.log('[runAgent suggest] step', trace.at(-1))

  // Step 2: build a writing-style profile from the user's own past messages.
  const style = styleProfile(input.messages, input.replyAs)
  trace.push('style_profile → built from prior messages')
  console.log('[runAgent suggest] step', trace.at(-1))

  // Step 3: single LLM call. Let the model infer language from context — JS
  // heuristics misclassify slang and code-switching.
  const system =
    `You are ${input.replyAs} writing a quick chat reply.\n` +
    `LANGUAGE — reply in the same language(s) as the most recent messages. ` +
    `Match exactly: if they are in Malay or English-Malay rojak, reply the same way. ` +
    `If Chinese, reply in Chinese. If English with slang, keep the slang. ` +
    `Never translate. Never switch languages.\n\n` +
    `STYLE — write like ${input.replyAs} writes. Match their length, casing, ` +
    `punctuation, slang, emoji use, and laugh markers exactly.\n${style}\n\n` +
    `Produce THREE replies that take DIFFERENT conversational moves. Pick three ` +
    `moves that genuinely fit this moment — examples of move types (not a fixed ` +
    `recipe): a direct response/acknowledgement, a clarifying or follow-up ` +
    `question, a proposal/suggestion/idea, an opinion or reaction, a redirect to ` +
    `a different angle. The three replies must not paraphrase each other. ` +
    `Each one a different KIND of move.\n\n` +
    `Each reply: under 15 words, natural for this user.\n\n` +
    `Upcoming calendar (FYI, mention only if relevant):\n${calendar}\n\n` +
    `Return ONLY raw JSON in this exact shape — no prose, no markdown fences:\n` +
    `{"replies":["reply1","reply2","reply3"]}`
  const userPrompt =
    `Recent conversation:\n${history
      .map((m) => `${m.speaker}: ${m.text}`)
      .join('\n')}\n\nWhat are 3 short replies ${input.replyAs} could send next? Respond with JSON only.`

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
      return { kind: 'text', text: stripThinking(text).trim() || '(no summary)' }
    }
    case 'slash:translate': {
      const last = input.messages.at(-1)?.text ?? ''
      const { text } = await generateText({
        model: webllm('base'),
        prompt:
          `Translate the following message to ${input.targetLang}. ` +
          `Reply with ONLY the translated text, no commentary.\n\nMessage:\n${last}`,
      })
      return { kind: 'text', text: stripThinking(text).trim() }
    }
    case 'slash:tone': {
      const { text } = await generateText({
        model: webllm('base'),
        prompt:
          `Rewrite the following message in a ${input.style} tone. ` +
          `Reply with ONLY the rewritten text — no commentary, no quotes.\n\nMessage:\n${input.draft}`,
      })
      return { kind: 'text', text: stripThinking(text).trim() }
    }
    case 'slash:calendar':
      return { kind: 'calendar' }
  }
}

// Re-export so the calendar page can pre-seed events programmatically.
export { addEvent, listEvents }
