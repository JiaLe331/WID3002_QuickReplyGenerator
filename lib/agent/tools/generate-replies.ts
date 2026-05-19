import { tool, generateObject } from 'ai'
import { z } from 'zod'
import { webllm } from '@/lib/llm/aisdk-provider'
import { getActiveModel } from '@/lib/llm/engine'
import type { ModelId } from '@/lib/llm/registry'

export const generateReplies = tool({
  description:
    'Produce exactly 3 short reply candidates (under 15 words each), varied in intent.',
  inputSchema: z.object({
    history: z
      .array(z.object({ speaker: z.string(), text: z.string() }))
      .min(1),
    replyAs: z.string(),
    tone: z.string().default('casual'),
  }),
  execute: async ({ history, replyAs, tone }) => {
    const active: ModelId = (getActiveModel() ?? 'base') as ModelId
    const { object } = await generateObject({
      model: webllm(active),
      schema: z.object({ replies: z.array(z.string()).length(3) }),
      prompt:
        `You are ${replyAs} writing a quick reply. Tone: ${tone}. ` +
        `Each reply under 15 words, natural, vary in intent.\n\n` +
        `Conversation:\n${history
          .map((m) => `${m.speaker}: ${m.text}`)
          .join('\n')}\n\n` +
        `Return JSON: { "replies": [r1, r2, r3] }.`,
    })
    return object
  },
})
