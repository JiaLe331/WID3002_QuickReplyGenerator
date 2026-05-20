'use client'

import { useEffect, useState } from 'react'
import { MODELS, modelIds, SERVER_BASE_URL, type ModelId } from '@/lib/llm/registry'
import {
  loadModel,
  getStatus,
  getActiveModel,
  setActiveModel,
  refreshCachedStatuses,
  bootstrapActiveModel,
  type InitProgress,
} from '@/lib/llm/engine'

export default function ModelsPage() {
  const [progress, setProgress] = useState<Record<ModelId, InitProgress | null>>({
    base: null,
    finetuned: null,
  })
  const [active, setActive] = useState<ModelId | null>(null)
  const [busy, setBusy] = useState<ModelId | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [, force] = useState(0)

  useEffect(() => {
    refreshCachedStatuses().then(() => force((t) => t + 1))
    bootstrapActiveModel((p) =>
      console.log('[settings/models bootstrap]', p.text),
    )
      .then(() => setActive(getActiveModel()))
      .catch((e) => console.error('[settings/models bootstrap] failed', e))
    setActive(getActiveModel())
    const i = setInterval(() => {
      refreshCachedStatuses().then(() => force((t) => t + 1))
    }, 5000)
    return () => clearInterval(i)
  }, [])

  async function onUse(id: ModelId) {
    setErr(null)
    setBusy(id)
    try {
      await setActiveModel(id, (p) =>
        setProgress((prev) => ({ ...prev, [id]: p })),
      )
      setActive(id)
    } catch (e: unknown) {
      setErr(
        `Failed to activate ${MODELS[id].label}: ${
          e instanceof Error ? e.message : String(e)
        }`,
      )
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-xl font-semibold mb-1">AI models</h1>
      <p className="text-sm text-gray-600 mb-2">
        Inference runs on a local FastAPI server backed by mlx-lm. The frontend just
        proxies chat requests — no in-browser model loading.
      </p>
      <div className="text-xs text-gray-500 mb-6">
        Server: <span className="font-mono">{SERVER_BASE_URL}</span>
        <br />
        Start with:{' '}
        <code className="font-mono bg-gray-100 px-1 py-0.5 rounded">
          cd backend && ./serve.sh
        </code>
      </div>
      {err && (
        <div className="mb-4 p-3 rounded bg-red-50 border border-red-200 text-sm text-red-800">
          {err}
        </div>
      )}
      <div className="space-y-4">
        {modelIds.map((id) => {
          const m = MODELS[id]
          const status = getStatus(id)
          const p = progress[id]
          const isActive = active === id
          const isBusy = busy === id
          return (
            <div key={id} className="border rounded-lg p-4 bg-white">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <div className="font-medium">
                    {m.label}
                    {isActive && (
                      <span className="text-xs text-green-700 ml-2">(active)</span>
                    )}
                  </div>
                  <div className="text-xs text-gray-500">
                    status: <strong>{status}</strong> ·{' '}
                    <span className="font-mono">{m.serverModelId}</span>
                  </div>
                  {p && (
                    <div className="text-xs text-amber-700 mt-2">{p.text}</div>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    disabled={isBusy || status === 'unreachable'}
                    onClick={() => onUse(id)}
                    className="px-3 py-1.5 text-sm rounded bg-primary text-white disabled:opacity-50"
                  >
                    {isBusy ? 'Working…' : isActive ? 'Active' : 'Use'}
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
