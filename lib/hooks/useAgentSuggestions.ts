'use client'

import { useEffect, useRef, useState } from 'react'
import { runAgent, type ChatTurn } from '@/lib/agent'
import { getActiveModel } from '@/lib/llm/engine'

export function useAgentSuggestions(messages: ChatTurn[], replyAs: string) {
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [modelTick, setModelTick] = useState(0)
  // Each request gets an id. We only commit results from the most-recent id —
  // so re-runs from React strict mode (or rapid state changes) don't race.
  const reqIdRef = useRef(0)
  const lastKeyRef = useRef('')

  const key = JSON.stringify(messages.slice(-3))

  // Poll for active-model availability while it's still bootstrapping so the
  // suggestion bar fires the moment loadModel completes.
  useEffect(() => {
    if (getActiveModel()) return
    const i = setInterval(() => {
      if (getActiveModel()) {
        setModelTick((t) => t + 1)
        clearInterval(i)
      }
    }, 1000)
    return () => clearInterval(i)
  }, [modelTick])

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
      console.warn('[useAgentSuggestions] no active model yet — will retry when bootstrap finishes')
      setError('No model loaded')
      // Reset dedup so when the model arrives we will re-run.
      lastKeyRef.current = ''
      return
    }
    // Clear any prior "no model" error now that one is loaded.
    if (error === 'No model loaded') setError(null)
    if (key === lastKeyRef.current) {
      console.log('[useAgentSuggestions] dedup hit — skip')
      return
    }
    lastKeyRef.current = key

    const myId = ++reqIdRef.current
    setLoading(true)
    setError(null)

    const t0 = performance.now()
    console.log('[useAgentSuggestions] runAgent start', { reqId: myId })
    runAgent({ purpose: 'suggest', messages, replyAs })
      .then((o) => {
        const ms = Math.round(performance.now() - t0)
        if (myId !== reqIdRef.current) {
          console.log(`[useAgentSuggestions] stale result ignored (reqId ${myId} vs latest ${reqIdRef.current})`)
          return
        }
        console.log(`[useAgentSuggestions] runAgent done in ${ms}ms`, o)
        if (o.kind === 'suggest') setSuggestions(o.replies)
      })
      .catch((e) => {
        if (myId !== reqIdRef.current) return
        console.error('[useAgentSuggestions] runAgent threw', e)
        setError(e?.message ?? String(e))
      })
      .finally(() => {
        if (myId === reqIdRef.current) setLoading(false)
      })

    // NO cleanup that toggles a cancelled flag — that's what was killing
    // legit results in React strict mode. Stale results are filtered by id above.
  }, [key, replyAs, messages, modelTick])

  return { suggestions, loading, error }
}
