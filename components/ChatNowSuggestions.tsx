'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { useAgentSuggestions } from '@/lib/hooks/useAgentSuggestions'
import type { ChatTurn } from '@/lib/agent'
import { getActiveModel } from '@/lib/llm/engine'
import { recordShown, recordSelection, recordRegenerated } from '@/lib/eval/store'

interface Props {
  messages: ChatTurn[]
  replyAs: string
  onSelect: (text: string) => void
}

function RegenIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={spinning ? 'animate-spin' : ''}
    >
      <path d="M21 12a9 9 0 1 1-3.5-7.1" />
      <polyline points="21 4 21 10 15 10" />
    </svg>
  )
}

export default function ChatNowSuggestions({ messages, replyAs, onSelect }: Props) {
  const { suggestions, loading, error, regenerate } = useAgentSuggestions(messages, replyAs)

  const entryIdRef = useRef<string | null>(null)
  const prevKeyRef = useRef<string>('')

  useEffect(() => {
    if (loading || suggestions.length === 0) return
    const key = suggestions.join('||')
    if (key === prevKeyRef.current) return
    prevKeyRef.current = key
    recordShown(getActiveModel() ?? 'finetuned', replyAs, suggestions)
      .then((id) => { entryIdRef.current = id })
      .catch(() => {})
  }, [suggestions, loading, replyAs])

  if (error === 'No model loaded') {
    return (
      <div className="text-xs text-gray-500 mb-2">
        No AI model loaded.{' '}
        <Link href="/settings/models" className="text-primary underline">
          Open settings
        </Link>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center gap-2 mb-2 text-xs text-red-500">
        <span>Suggestion error: {error}</span>
        <button
          onClick={regenerate}
          className="text-primary hover:underline inline-flex items-center gap-1"
        >
          <RegenIcon spinning={false} /> Retry
        </button>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2 mb-2 flex-wrap">
      {loading || suggestions.length === 0
        ? [0, 1, 2].map((i) => (
            <div key={i} className="h-7 w-24 rounded-full bg-gray-100 animate-pulse" />
          ))
        : suggestions.map((s, i) => (
            <button
              key={`${i}:${s}`}
              onClick={() => {
                if (entryIdRef.current) recordSelection(entryIdRef.current, i).catch(() => {})
                onSelect(s)
              }}
              className="px-3 py-1.5 text-sm bg-blue-50 text-primary border border-primary/20 rounded-full hover:bg-blue-100 transition-colors duration-150 cursor-pointer"
            >
              {s}
            </button>
          ))}
      <button
        onClick={() => {
          if (entryIdRef.current) recordRegenerated(entryIdRef.current).catch(() => {})
          regenerate()
        }}
        disabled={loading}
        aria-label="Regenerate suggestions"
        title="Regenerate suggestions"
        className="ml-auto w-7 h-7 rounded-full text-gray-500 hover:text-primary hover:bg-blue-50 disabled:opacity-40 flex items-center justify-center transition-colors"
      >
        <RegenIcon spinning={loading} />
      </button>
    </div>
  )
}
