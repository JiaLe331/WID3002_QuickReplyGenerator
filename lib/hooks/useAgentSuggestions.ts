'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { runAgent, type ChatTurn } from '@/lib/agent'
import { getActiveModel } from '@/lib/llm/engine'

export function useAgentSuggestions(messages: ChatTurn[], replyAs: string) {
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [modelTick, setModelTick] = useState(0)
  const [regenTick, setRegenTick] = useState(0)
  const reqIdRef = useRef(0)
  const lastKeyRef = useRef('')
  const abortRef = useRef<AbortController | null>(null)

  const key = JSON.stringify(messages.slice(-3))

  // Poll for active model while bootstrapping so the bar fires once ready.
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
      regenTick,
      key,
    })
    if (!messages.length) return
    if (!getActiveModel()) {
      setError('No model loaded')
      lastKeyRef.current = ''
      return
    }
    if (error === 'No model loaded') setError(null)
    // Skip dedup if user pressed Regenerate.
    if (regenTick === 0 && key === lastKeyRef.current) {
      console.log('[useAgentSuggestions] dedup hit — skip')
      return
    }
    lastKeyRef.current = key

    // Cancel any in-flight request before firing a new one — stops the mlx
    // server from queuing generations nobody is waiting for.
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac

    const myId = ++reqIdRef.current
    setLoading(true)
    setError(null)

    const t0 = performance.now()
    console.log('[useAgentSuggestions] runAgent start', { reqId: myId })
    runAgent({ purpose: 'suggest', messages, replyAs, signal: ac.signal })
      .then((o) => {
        const ms = Math.round(performance.now() - t0)
        if (myId !== reqIdRef.current) return
        console.log(`[useAgentSuggestions] runAgent done in ${ms}ms`, o)
        if (o.kind === 'suggest') setSuggestions(o.replies)
      })
      .catch((e) => {
        if (ac.signal.aborted) return // expected on navigate/regen — ignore
        if (myId !== reqIdRef.current) return
        console.error('[useAgentSuggestions] runAgent threw', e)
        setError(e?.message ?? String(e))
      })
      .finally(() => {
        if (myId === reqIdRef.current) setLoading(false)
      })

    // Abort on unmount or before the effect re-runs.
    return () => ac.abort()
  }, [key, replyAs, messages, modelTick, regenTick])

  const regenerate = useCallback(() => {
    // Bypass dedup once, then return to normal dedup behavior.
    lastKeyRef.current = ''
    setRegenTick((t) => t + 1)
  }, [])

  return { suggestions, loading, error, regenerate }
}
