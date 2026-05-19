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
    console.log('[useAgentSuggestions] effect fired', {
      msgCount: messages.length,
      replyAs,
      activeModel: getActiveModel(),
      key,
    })
    if (!messages.length) {
      console.log('[useAgentSuggestions] no messages — skip')
      return
    }
    if (!getActiveModel()) {
      console.warn('[useAgentSuggestions] no active model — go to /settings/models')
      setError('No model loaded')
      return
    }
    if (key === lastKey.current) {
      console.log('[useAgentSuggestions] dedup hit — skip')
      return
    }
    lastKey.current = key

    let cancelled = false
    setLoading(true)
    setError(null)

    const t0 = performance.now()
    console.log('[useAgentSuggestions] runAgent start')
    runAgent({ purpose: 'suggest', messages, replyAs })
      .then((o) => {
        if (cancelled) return
        const ms = Math.round(performance.now() - t0)
        console.log(`[useAgentSuggestions] runAgent done in ${ms}ms`, o)
        if (o.kind === 'suggest') setSuggestions(o.replies)
      })
      .catch((e) => {
        console.error('[useAgentSuggestions] runAgent threw', e)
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
