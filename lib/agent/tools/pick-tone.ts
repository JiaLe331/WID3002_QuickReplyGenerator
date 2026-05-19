import { tool, generateObject } from 'ai'
import { z } from 'zod'
import { webllm } from '@/lib/llm/aisdk-provider'
import { getActiveModel } from '@/lib/llm/engine'

const Tone = z.enum(['casual', 'formal', 'playful', 'apologetic'])

export const pickTone = tool({
  description: 'Pick the best reply tone for the current chat history.',
  inputSchema: z.object({
    history: z
      .array(z.object({ speaker: z.string(), text: z.string() }))
      .min(1),
  }),
  execute: async ({ history }) => {
    const active = getActiveModel() ?? 'base'
    const { object } = await generateObject({
      model: webllm(active),
      schema: z.object({ tone: Tone }),
      prompt:
        `Recent messages:\n${history
          .map((m) => `${m.speaker}: ${m.text}`)
          .join('\n')}\n\nWhich tone best fits the reply?`,
    })
    return object
  },
})
