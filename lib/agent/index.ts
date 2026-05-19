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

const SYS = {
  suggest: (replyAs: string) =>
    `You are an assistant generating quick reply suggestions for ${replyAs}. ` +
    `Use tools to detect language, pick tone, optionally consult the calendar, ` +
    `then call generate_replies as the final step to produce exactly 3 short replies.`,
  summarize: 'You summarize chats. Call summarize_history once and return the result.',
  translate: (lang: string) =>
    `You translate text. First call detect_language on the last message, then translate it to ${lang}. ` +
    `Reply with only the translated text.`,
  tone: (style: string) =>
    `Rewrite the user's draft in a ${style} tone. Reply with only the rewritten text — no commentary.`,
}

function fallbackReplies(): string[] {
  return ['Sure', 'OK', 'Talk later']
}

function tryParseReplies(text: string): string[] | undefined {
  try {
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed?.replies) && parsed.replies.length === 3) {
      return parsed.replies.map(String)
    }
  } catch { /* ignore */ }
  return undefined
}

export async function runAgent(input: AgentInput): Promise<AgentOutput> {
  switch (input.purpose) {
    case 'suggest': {
      const { text, toolResults } = await generateText({
        model: webllm('base'),
        system: SYS.suggest(input.replyAs),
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
      type ToolResultLike = { toolName?: string; output?: unknown }
      const list = (toolResults as ToolResultLike[] | undefined) ?? []
      const fromTool = list.slice().reverse().find((t) => t?.toolName === 'generate_replies')
      const output = fromTool?.output as { replies?: unknown } | undefined
      const fromToolReplies: string[] | undefined = Array.isArray(output?.replies)
        ? (output.replies as unknown[]).map(String)
        : undefined
      const replies = fromToolReplies ?? tryParseReplies(text) ?? fallbackReplies()
      return { kind: 'suggest', replies }
    }
    case 'slash:summarize': {
      const { text } = await generateText({
        model: webllm('base'),
        system: SYS.summarize,
        prompt: JSON.stringify({ messages: input.messages }),
        tools: { summarize_history: summarizeHistory },
        stopWhen: stepCountIs(2),
      })
      return { kind: 'text', text: text.trim() || '(no summary)' }
    }
    case 'slash:translate': {
      const last = input.messages.at(-1)?.text ?? ''
      const { text } = await generateText({
        model: webllm('base'),
        system: SYS.translate(input.targetLang),
        prompt: `Translate to ${input.targetLang}:\n${last}`,
        tools: { detect_language: detectLanguage },
        stopWhen: stepCountIs(2),
      })
      return { kind: 'text', text: text.trim() }
    }
    case 'slash:tone': {
      const { text } = await generateText({
        model: webllm('base'),
        system: SYS.tone(input.style),
        prompt: input.draft,
        stopWhen: stepCountIs(1),
      })
      return { kind: 'text', text: text.trim() }
    }
    case 'slash:calendar':
      return { kind: 'calendar' }
  }
}

// Expose createEvent so the calendar UI/agent can reference the same tool name.
export { createEvent }
