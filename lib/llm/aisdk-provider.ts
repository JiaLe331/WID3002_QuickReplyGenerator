'use client'

import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { MODELS, SERVER_BASE_URL, type ModelId } from './registry'

// AI SDK provider pointing at the local mlx-lm FastAPI server
// (backend/server.py → http://localhost:8000/v1). The server speaks
// OpenAI's /v1/chat/completions schema, so createOpenAICompatible
// works directly — no custom fetch shim needed.
const provider = createOpenAICompatible({
  name: 'mlx-server',
  baseURL: `${SERVER_BASE_URL}/v1`,
})

export function mlxModel(id: ModelId) {
  return provider(MODELS[id].serverModelId)
}
