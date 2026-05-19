import { describe, it, expect } from 'vitest'
import { MODELS, modelIds } from '@/lib/llm/registry'

describe('model registry', () => {
  it('exposes base + finetuned ids', () => {
    expect(modelIds).toEqual(['base', 'finetuned'])
  })
  it('base uses WebLLM prebuilt registry (no modelUrl)', () => {
    expect(MODELS.base.modelUrl).toBeUndefined()
    expect(MODELS.base.mlcId).toMatch(/Qwen3-1\.7B/)
  })
  it('finetuned has local /models/ URL + WASM lib path', () => {
    expect(MODELS.finetuned.modelUrl).toMatch(/^\/models\//)
    expect(MODELS.finetuned.modelLib).toMatch(/\.wasm$/)
  })
})
