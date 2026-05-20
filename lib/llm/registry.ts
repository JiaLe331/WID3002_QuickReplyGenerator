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

/** Server base URL (Next.js → mlx-lm FastAPI server). Override via NEXT_PUBLIC_LLM_SERVER. */
export const SERVER_BASE_URL =
  (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_LLM_SERVER) ||
  'http://localhost:8000'
