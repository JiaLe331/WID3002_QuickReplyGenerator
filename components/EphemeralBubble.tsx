'use client'

import type { EphemeralBubble as Payload } from '@/lib/slash/router'

const STYLES = {
  text: 'bg-amber-50 border-amber-200 text-amber-900',
  calendar: 'bg-blue-50 border-blue-200 text-blue-900',
  error: 'bg-red-50 border-red-200 text-red-800',
} as const

export default function EphemeralBubble({ b }: { b: Payload }) {
  return (
    <div
      className={`my-2 mx-auto max-w-md rounded-2xl border px-4 py-3 text-sm shadow-sm ${STYLES[b.kind]}`}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium opacity-80 mb-1">
        <span aria-hidden>🔒</span>
        <span>only visible to you</span>
      </div>
      <pre className="whitespace-pre-wrap font-sans">{b.body}</pre>
    </div>
  )
}
