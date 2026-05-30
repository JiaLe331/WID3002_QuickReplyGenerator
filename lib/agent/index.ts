import { generateText } from 'ai'
import { mlxModel } from '@/lib/llm/aisdk-provider'
import { getActiveModel } from '@/lib/llm/engine'
import { listEvents } from '@/lib/calendar/store'

export type ChatTurn = { speaker: string; text: string }

export type AgentInput = { purpose: 'suggest'; messages: ChatTurn[]; replyAs: string }

export type AgentOutput = { kind: 'suggest'; replies: string[]; trace: string[] }

// ---------------------------------------------------------------------------
// JSON parsing helpers
// ---------------------------------------------------------------------------

function stripThinking(s: string): string {
  // Qwen3 emits <think>...</think> before the real answer.
  // Drop closed blocks, then any unclosed trailing <think> (max_tokens
  // ran out mid-thought) so we don't harvest reasoning bullets as replies.
  return s
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trim()
}

function extractThinking(s: string): string {
  // Pull the model's <think>...</think> reasoning (closed or trailing-unclosed)
  // so it can be logged separately from the answer.
  const closed = [...s.matchAll(/<think>([\s\S]*?)<\/think>/gi)].map((m) => m[1].trim())
  if (closed.length) return closed.join('\n---\n')
  const open = s.match(/<think>([\s\S]*)$/i)
  return open ? open[1].trim() : ''
}

function stripFences(s: string): string {
  return s.replace(/^\s*```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
}

/** Drop duplicates (case-insensitive, whitespace-normalized). Preserves order. */
function dedupeReplies(replies: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const r of replies) {
    const norm = r.trim().toLowerCase().replace(/\s+/g, ' ')
    if (!norm || seen.has(norm)) continue
    seen.add(norm)
    out.push(r.trim())
  }
  return out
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
        const unique = dedupeReplies(obj.replies.map(String))
        if (unique.length >= 1) return unique.slice(0, 3)
      }
    } catch {
      /* keep trying */
    }
  }

  try {
    const obj = JSON.parse(cleaned)
    const arr = Array.isArray(obj?.replies) ? obj.replies : Array.isArray(obj) ? obj : null
    if (arr) {
      const unique = dedupeReplies(arr.map(String))
      if (unique.length >= 1) return unique.slice(0, 3)
    }
  } catch {
    /* fall through */
  }

  const numbered = [...cleaned.matchAll(/^\s*\d+[.)]\s*(.+?)\s*$/gm)].map((m) => m[1])
  if (numbered.length >= 1) {
    const unique = dedupeReplies(numbered)
    if (unique.length >= 1) return unique.slice(0, 3)
  }
  const dashed = [...cleaned.matchAll(/^\s*[-*]\s*(.+?)\s*$/gm)].map((m) => m[1])
  if (dashed.length >= 1) {
    const unique = dedupeReplies(dashed)
    if (unique.length >= 1) return unique.slice(0, 3)
  }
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
      model: mlxModel('base'),
      prompt: `Summarize this chat in one short sentence:\n${transcript}\n\nSummary:`,
      maxOutputTokens: 1024,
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

async function calendarSnippet(): Promise<string> {
  const now = Date.now()
  const window = await listEvents(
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

// Lightweight heuristic — is the thread using chat short-forms?
// (Any "word" 1–3 letters with no vowel, OR contains digits, OR is
//  a recognised question particle, OR x-prefixed Malay negation.)
// We only need a yes/no signal; the LLM itself decodes the meaning.
function hasShortforms(messages: ChatTurn[]): boolean {
  return messages.some((m) =>
    /(\b[bcdfghjklmnpqrstvwxz]{1,3}\b|\bx[a-z]+\b|\b\w*\d+\w*\b)/i.test(m.text),
  )
}

function styleProfile(history: ChatTurn[], replyAs: string): Profile {
  const own = history
    .filter((m) => m.speaker === replyAs)
    .slice(-6)
    .map((m) => m.text.trim())
    .filter(Boolean)
  const others = history
    .filter((m) => m.speaker !== replyAs)
    .slice(-6)
    .map((m) => `${m.speaker}: ${m.text.trim()}`)
    .filter(Boolean)
  const registerLine = hasShortforms(history)
    ? `\nThis thread uses chat short-forms / abbreviations. Decode them ` +
      `from context (use your own knowledge of Malay/English/Chinese chat ` +
      `slang) and reply in the SAME short-form style. Do NOT expand ` +
      `short-forms into their full spelling.`
    : ''
  const otherBlock = others.length
    ? `\nOther speakers in this thread (mirror their register, abbreviations, code-switching):\n${others
        .map((s) => `  • ${s}`)
        .join('\n')}`
    : ''

  if (own.length === 0) {
    return {
      ownCount: 0,
      block:
        `(no prior messages from ${replyAs} — fall back to matching the other speakers' language and register)` +
        otherBlock +
        registerLine,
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
    block:
      `Examples of how ${replyAs} writes:\n${samples}\nStyle signals: ${signals}` +
      otherBlock +
      registerLine,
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

  const calendar = await calendarSnippet()
  trace.push(`lookup_calendar → ${calendar.split('\n').length} events`)
  console.log('[runAgent suggest] step', trace.at(-1))

  const style = styleProfile(input.messages, input.replyAs)
  trace.push(
    `style_profile → built from ${style.ownCount} prior message(s) by ${input.replyAs}`,
  )
  console.log('[runAgent suggest] step', trace.at(-1))

  const langRule =
    style.ownCount >= 2
      ? `LANGUAGE — write in the SAME language(s) ${input.replyAs} uses in the ` +
        `examples below. ${input.replyAs}'s language is the source of truth. ` +
        `Even if the other speaker writes in a different language, you reply in ` +
        `${input.replyAs}'s language. Preserve their slang, code-switching, rojak ` +
        `mix, particles (lah, lor, leh, etc.). Never translate.`
      : `LANGUAGE — reply in the SAME language as the most recent incoming ` +
        `message. If they wrote Malay, reply in Malay. If they wrote Chinese, ` +
        `reply in Chinese. If English, English. Preserve their slang, ` +
        `code-switching, rojak mix, particles (lah, lor, leh, etc.). ` +
        `Never translate, never switch language on them.`

  const system =
    `You are ${input.replyAs} writing a quick chat reply.\n` +
    `${langRule}\n\n` +
    `STYLE — write like ${input.replyAs} writes. Match their length, casing, ` +
    `punctuation, slang, emoji use, and laugh markers exactly.\n${style.block}\n\n` +
    `REGISTER — mirror the abbreviations, acronyms, and short-forms already ` +
    `used in this thread. Decode them from context (Malay / English / Chinese ` +
    `chat slang) before replying, then reply in the SAME short-form style ` +
    `— never the spelled-out full form. Keep particles and code-switching ` +
    `exactly as they appear in the thread.\n\n` +
    `NEVER introduce yourself or state your name. Do NOT start with "I'm ${input.replyAs}", ` +
    `"This is ${input.replyAs}", or anything similar. The other person already knows who you are.\n\n` +
    `DO NOT echo or repeat the other person's question verbatim. Answer it or ` +
    `move the conversation forward — don't just quote what they said back at them.\n\n` +
    `Keep your <think> reasoning short — at most 4–5 short sentences. The replies ` +
    `themselves matter; long reasoning wastes the token budget.\n\n` +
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

  const replyModel = getActiveModel() ?? 'base'
  trace.push(`generate_replies → model=${replyModel}`)
  console.log(
    `%c[runAgent suggest] SYSTEM PROMPT (model=${replyModel})`,
    'color:#0a0;font-weight:bold',
    `\n${system}`,
  )
  console.log('[runAgent suggest] USER PROMPT\n', userPrompt)
  const { text } = await generateText({
    model: mlxModel(replyModel),
    system,
    prompt: userPrompt,
    // Thinking mode burns tokens before the JSON. 3072 leaves room
    // even when the model reasons in full sentences.
    maxOutputTokens: 3072,
  })
  trace.push(`generate_replies → ${text.length} chars`)
  const thinking = extractThinking(text)
  if (thinking) {
    console.log(
      '%c[runAgent suggest] THINKING',
      'color:#a60;font-weight:bold',
      `\n${thinking}`,
    )
  } else {
    console.log('[runAgent suggest] THINKING — (none; reasoning disabled)')
  }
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
