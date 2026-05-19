'use client'

import Link from 'next/link'
import { useAgentSuggestions } from '@/lib/hooks/useAgentSuggestions'
import type { ChatTurn } from '@/lib/agent'

interface Props {
  messages: ChatTurn[]
  replyAs: string
  onSelect: (text: string) => void
}

export default function ChatNowSuggestions({ messages, replyAs, onSelect }: Props) {
  const { suggestions, loading, error } = useAgentSuggestions(messages, replyAs)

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
    return <div className="text-xs text-red-500 mb-2">Suggestion error: {error}</div>
  }

  if (loading || suggestions.length === 0) {
    return (
      <div className="flex gap-2 mb-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-7 w-24 rounded-full bg-gray-100 animate-pulse" />
        ))}
      </div>
    )
  }

  return (
    <div className="flex gap-2 mb-2 flex-wrap">
      {suggestions.map((s) => (
        <button
          key={s}
          onClick={() => onSelect(s)}
          className="px-3 py-1.5 text-sm bg-blue-50 text-primary border border-primary/20 rounded-full hover:bg-blue-100 transition-colors duration-150 cursor-pointer"
        >
          {s}
        </button>
      ))}
    </div>
  )
}
