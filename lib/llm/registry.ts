export type ModelId = 'base' | 'finetuned'

export interface ModelConfig {
  id: ModelId
  mlcId: string
  label: string
  sizeMB: number
  /** Local URL prefix served from public/ for non-registry models. */
  modelUrl?: string
  /** WASM library URL for non-registry models. */
  modelLib?: string
}

export const MODELS: Record<ModelId, ModelConfig> = {
  base: {
    id: 'base',
    mlcId: 'Qwen3-1.7B-q4f16_1-MLC',
    label: 'Qwen3-1.7B (base)',
    sizeMB: 1024,
  },
  finetuned: {
    id: 'finetuned',
    mlcId: 'Qwen3-1.7B-quickreply-q4f16_1-MLC',
    label: 'Qwen3-1.7B (fine-tuned)',
    sizeMB: 1024,
    modelUrl: '/models/qwen3-1.7b-quickreply-MLC/',
    modelLib:
      '/models/qwen3-1.7b-quickreply-MLC/qwen3-1.7b-q4f16_1-ctx4k_cs1k-webgpu.wasm',
  },
}

export const modelIds: ModelId[] = ['base', 'finetuned']
