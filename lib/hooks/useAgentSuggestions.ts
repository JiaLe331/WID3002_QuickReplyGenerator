'use client'

import { useEffect, useRef, useState } from 'react'
import { runAgent, type ChatTurn } from '@/lib/agent'
import { getActiveModel } from '@/lib/llm/engine'

export function useAgentSuggestions(messages: ChatTurn[], replyAs: string) {
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lastKey = useRef('')

  const key = JSON.stringify(messages.slice(-3))

  useEffect(() => {
    if (!messages.length) return
    if (!getActiveModel()) {
      setError('No model loaded')
      return
    }
    if (key === lastKey.current) return
    lastKey.current = key

    let cancelled = false
    setLoading(true)
    setError(null)

    runAgent({ purpose: 'suggest', messages, replyAs })
      .then((o) => {
        if (cancelled) return
        if (o.kind === 'suggest') setSuggestions(o.replies)
      })
      .catch((e) => {
        if (!cancelled) setError(e?.message ?? String(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [key, replyAs, messages])

  return { suggestions, loading, error }
}
