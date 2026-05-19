import { describe, it, expect } from 'vitest'
import { detectLanguageImpl } from '@/lib/agent/tools/detect-language'

describe('detect_language', () => {
  it('detects english', () => {
    expect(detectLanguageImpl('hello there friend')).toBe('en')
  })
  it('detects mandarin', () => {
    expect(detectLanguageImpl('你好朋友')).toBe('zh')
  })
  it('detects malay by stopwords', () => {
    expect(detectLanguageImpl('saya nak makan sekarang')).toBe('ms')
  })
  it('returns mixed for cross-script', () => {
    expect(detectLanguageImpl('lol 你好 sekarang')).toBe('mixed')
  })
})
