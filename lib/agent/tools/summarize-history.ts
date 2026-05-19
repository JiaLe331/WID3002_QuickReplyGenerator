import { tool, generateText } from 'ai'
import { z } from 'zod'
import { webllm } from '@/lib/llm/aisdk-provider'
import { getActiveModel } from '@/lib/llm/engine'

export const summarizeHistory = tool({
  description: 'Summarize the recent chat history in one short sentence.',
  inputSchema: z.object({
    messages: z
      .array(z.object({ speaker: z.string(), text: z.string() }))
      .min(1),
  }),
  execute: async ({ messages }) => {
    const active = getActiveModel() ?? 'base'
    const transcript = messages.map((m) => `${m.speaker}: ${m.text}`).join('\n')
    const { text } = await generateText({
      model: webllm(active),
      prompt: `Summarize this chat in one short sentence:\n${transcript}\n\nSummary:`,
    })
    return { summary: text.trim() }
  },
})
