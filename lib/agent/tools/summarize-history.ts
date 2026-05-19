import { tool, generateText } from 'ai'
import { z } from 'zod'
import { webllm } from '@/lib/llm/aisdk-provider'

export const summarizeHistory = tool({
  description: 'Summarize the recent chat history in one short sentence.',
  inputSchema: z.object({
    messages: z
      .array(z.object({ speaker: z.string(), text: z.string() }))
      .min(1),
  }),
  // Always use base model — finetuned LoRA is reply-style only, no summary training.
  execute: async ({ messages }) => {
    const transcript = messages.map((m) => `${m.speaker}: ${m.text}`).join('\n')
    const { text } = await generateText({
      model: webllm('base'),
      prompt: `Summarize this chat in one short sentence:\n${transcript}\n\nSummary:`,
    })
    return { summary: text.trim() }
  },
})
