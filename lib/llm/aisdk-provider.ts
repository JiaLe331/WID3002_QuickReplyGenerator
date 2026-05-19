'use client'

import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { openAIChat } from './engine'
import { MODELS, type ModelId } from './registry'

/**
 * AI SDK provider that routes OpenAI-compatible chat completion requests
 * directly to the in-process WebLLM MLCEngine — no HTTP hop.
 */
const webllmFetch: typeof fetch = async (_url, init) => {
  const body = init?.body ? JSON.parse(init.body as string) : {}
  const out = await openAIChat(body)
  if (body.stream) {
    // MLCEngine returns an AsyncIterable of OpenAI-shape chunks when stream=true.
    // Re-encode as SSE so @ai-sdk/openai-compatible can parse it.
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const enc = new TextEncoder()
        try {
          for await (const chunk of out as AsyncIterable<unknown>) {
            controller.enqueue(enc.encode(`data: ${JSON.stringify(chunk)}\n\n`))
          }
          controller.enqueue(enc.encode('data: [DONE]\n\n'))
        } catch (err) {
          controller.error(err)
          return
        }
        controller.close()
      },
    })
    return new Response(stream, {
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
  fetch: webllmFetch,
})

export function webllm(id: ModelId) {
  return provider(MODELS[id].mlcId)
}
