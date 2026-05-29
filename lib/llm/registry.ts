export type ModelId = 'base' | 'finetuned'

export interface ModelConfig {
  id: ModelId
  /** Model identifier the FastAPI server understands (`/v1/models`). */
  serverModelId: string
  label: string
}

export const MODELS: Record<ModelId, ModelConfig> = {
  base: {
    id: 'base',
    serverModelId: 'qwen3-4b-base',
    label: 'Qwen3-4B (base)',
  },
  finetuned: {
    id: 'finetuned',
    serverModelId: 'qwen3-4b-quickreply',
    label: 'Qwen3-4B (quick-reply fine-tuned)',
  },
}

export const modelIds: ModelId[] = ['base', 'finetuned']

/**
 * Base URL the browser uses to reach the mlx-lm server.
 *
 * Default: the same origin the app is served from + `/llm`, which Next.js
 * proxies to the FastAPI server (see next.config.mjs `rewrites`). This means
 * it works on localhost AND through an ngrok tunnel with no CORS and no extra
 * config — the browser only ever talks to one origin.
 *
 * Override with NEXT_PUBLIC_LLM_SERVER to point straight at a server instead.
 */
function resolveServerBaseUrl(): string {
  const override =
    typeof process !== 'undefined' && process.env.NEXT_PUBLIC_LLM_SERVER
  if (override) return override
  // Browser: use current origin so it follows whatever host (localhost/ngrok).
  if (typeof window !== 'undefined') return `${window.location.origin}/llm`
  // Server-side fallback (no browser LLM calls happen here today).
  return 'http://localhost:8000'
}

export const SERVER_BASE_URL = resolveServerBaseUrl()
