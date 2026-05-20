import { describe, it, expect } from 'vitest'
import { MODELS, modelIds, SERVER_BASE_URL } from '@/lib/llm/registry'

describe('model registry', () => {
  it('exposes base + finetuned ids', () => {
    expect(modelIds).toEqual(['base', 'finetuned'])
  })
  it('base + ft map to distinct server model ids', () => {
    expect(MODELS.base.serverModelId).toBe('qwen3-4b-base')
    expect(MODELS.finetuned.serverModelId).toBe('qwen3-4b-quickreply')
    expect(MODELS.base.serverModelId).not.toBe(MODELS.finetuned.serverModelId)
  })
  it('defaults to local mlx server', () => {
    expect(SERVER_BASE_URL).toMatch(/^https?:\/\//)
  })
})
