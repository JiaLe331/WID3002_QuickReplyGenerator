import { tool } from 'ai'
import { z } from 'zod'

const MS_STOPWORDS = [
  'saya', 'nak', 'tak', 'tidak', 'sekarang', 'awak', 'kita', 'kami',
  'lah', 'kah', 'sangat', 'macam', 'apa', 'mana', 'dengan', 'untuk',
]

type Lang = 'en' | 'ms' | 'zh' | 'mixed'

export function detectLanguageImpl(text: string): Lang {
  const hasCJK = /[一-鿿]/.test(text)
  const tokens = text.toLowerCase().split(/\W+/).filter(Boolean)
  const msHits = tokens.filter((t) => MS_STOPWORDS.includes(t)).length
  const hasMS = msHits >= 1
  const hasEN = /[a-z]/i.test(text) && !hasMS
  const flags = [hasCJK, hasMS, hasEN].filter(Boolean).length
  if (flags > 1) return 'mixed'
  if (hasCJK) return 'zh'
  if (hasMS) return 'ms'
  return 'en'
}

export const detectLanguage = tool({
  description: 'Detect the dominant language of a string. Returns "en", "ms", "zh", or "mixed".',
  inputSchema: z.object({ text: z.string().min(1) }),
  execute: async ({ text }) => ({ language: detectLanguageImpl(text) }),
})
