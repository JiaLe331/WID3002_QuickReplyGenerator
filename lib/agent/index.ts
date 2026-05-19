import { generateText } from 'ai'
import { webllm } from '@/lib/llm/aisdk-provider'
import { listEvents } from '@/lib/calendar/store'

export type ChatTurn = { speaker: string; text: string }

export type AgentInput = { purpose: 'suggest'; messages: ChatTurn[]; replyAs: string }

export type AgentOutput = { kind: 'suggest'; replies: string[]; trace: string[] }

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

  try {
    const obj = JSON.parse(cleaned)
    if (Array.isArray(obj?.replies)) return obj.replies.slice(0, 3).map(String)
    if (Array.isArray(obj)) return obj.slice(0, 3).map(String)
  } catch {
    /* fall through */
  }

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
// suggest pipeline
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
      { speaker: 'system', text: `Earlier conversation summary: ${stripThinking(text).trim()}` },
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

interface Profile {
  block: string
  ownCount: number
}

function styleProfile(history: ChatTurn[], replyAs: string): Profile {
  const own = history
    .filter((m) => m.speaker === replyAs)
    .slice(-6)
    .map((m) => m.text.trim())
    .filter(Boolean)
  if (own.length === 0) {
    return {
      ownCount: 0,
      block:
        '(no prior messages from this user — fall back to matching the other speaker’s language and register)',
    }
  }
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
  return {
    ownCount: own.length,
    block: `Examples of how ${replyAs} writes:\n${samples}\nStyle signals: ${signals}`,
  }
}

async function runSuggest(input: {
  messages: ChatTurn[]
  replyAs: string
}): Promise<{ replies: string[]; trace: string[] }> {
  const trace: string[] = []
  const history = await summarizeIfLong(input.messages)
  trace.push(
    input.messages.length > 10
      ? `history → ${input.messages.length} turns total; older summarized + last 4 kept verbatim`
      : `history → ${input.messages.length} turns sent verbatim (max 10 before summarization)`,
  )
  console.log('[runAgent suggest] step', trace.at(-1))

  const calendar = calendarSnippet()
  trace.push(`lookup_calendar → ${calendar.split('\n').length} events`)
  console.log('[runAgent suggest] step', trace.at(-1))

  const style = styleProfile(input.messages, input.replyAs)
  trace.push(
    `style_profile → built from ${style.ownCount} prior message(s) by ${input.replyAs}`,
  )
  console.log('[runAgent suggest] step', trace.at(-1))

  const langRule =
    style.ownCount > 0
      ? `LANGUAGE — write in the SAME language(s) ${input.replyAs} uses in the ` +
        `examples below. ${input.replyAs}'s language is the source of truth. ` +
        `Even if the other speaker writes in a different language, you reply in ` +
        `${input.replyAs}'s language. Preserve their slang, code-switching, rojak ` +
        `mix, particles (lah, lor, leh, etc.). Never translate.`
      : `LANGUAGE — reply in the same language(s) as the most recent messages. ` +
        `Match exactly including slang and code-switching. Never translate.`

  const system =
    `You are ${input.replyAs} writing a quick chat reply.\n` +
    `${langRule}\n\n` +
    `STYLE — write like ${input.replyAs} writes. Match their length, casing, ` +
    `punctuation, slang, emoji use, and laugh markers exactly.\n${style.block}\n\n` +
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
  console.log('[runAgent] start', { purpose: input.purpose, msgs: input.messages.length })
  const out = await runSuggest({ messages: input.messages, replyAs: input.replyAs })
  console.log('[runAgent] suggest done', out)
  return { kind: 'suggest', ...out }
}
