'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { getActiveModel, getStatus, bootstrapActiveModel } from '@/lib/llm/engine'

export default function ModelStatusBadge() {
  const [, force] = useState(0)
  useEffect(() => {
    // Restore last-active model on every page mount so the agent can use it
    // without the user clicking Download again.
    bootstrapActiveModel((p) => console.log('[bootstrap]', p.text)).catch((e) =>
      console.error('[bootstrap] failed', e),
    )
    const i = setInterval(() => force((t) => t + 1), 1000)
    return () => clearInterval(i)
  }, [])

  const active = getActiveModel()
  const status = active ? getStatus(active) : 'unknown'
  const color =
    status === 'ready'
      ? 'bg-green-100 text-green-700'
      : status === 'loading'
        ? 'bg-amber-100 text-amber-700'
        : status === 'unreachable'
          ? 'bg-red-100 text-red-700'
          : 'bg-gray-100 text-gray-600'

  return (
    <Link
      href="/settings/models"
      className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${color}`}
      title={`status: ${status}`}
    >
      🔒 {active ? `local: ${active}` : 'no model'}
    </Link>
  )
}
