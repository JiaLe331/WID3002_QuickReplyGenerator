'use client'

import { useEffect, useState } from 'react'
import { MODELS, modelIds, type ModelId } from '@/lib/llm/registry'
import {
  loadModel,
  deleteModel,
  getStatus,
  getActiveModel,
  setActiveModel,
  refreshCachedStatuses,
  bootstrapActiveModel,
} from '@/lib/llm/engine'
import type { InitProgressReport } from '@mlc-ai/web-llm'

export default function ModelsPage() {
  const [progress, setProgress] = useState<Record<ModelId, InitProgressReport | null>>({
    base: null,
    finetuned: null,
  })
  const [active, setActive] = useState<ModelId | null>(null)
  const [busy, setBusy] = useState<ModelId | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [, force] = useState(0)

  useEffect(() => {
    refreshCachedStatuses().then(() => force((t) => t + 1))
    bootstrapActiveModel((p) => console.log('[settings/models bootstrap]', p.text))
      .then(() => setActive(getActiveModel()))
      .catch((e) => console.error('[settings/models bootstrap] failed', e))
    setActive(getActiveModel())
    const i = setInterval(() => force((t) => t + 1), 1000)
    return () => clearInterval(i)
  }, [])

  async function onDownload(id: ModelId) {
    setErr(null)
    setBusy(id)
    try {
      await loadModel(id, (p) => setProgress((prev) => ({ ...prev, [id]: p })))
      setActive(id)
    } catch (e: unknown) {
      setErr(`Failed to load ${MODELS[id].label}: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(null)
    }
  }

  async function onUse(id: ModelId) {
    setErr(null)
    setBusy(id)
    try {
      await setActiveModel(id, (p) => setProgress((prev) => ({ ...prev, [id]: p })))
      setActive(id)
    } catch (e: unknown) {
      setErr(`Failed to activate ${MODELS[id].label}: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(null)
    }
  }

  async function onRemove(id: ModelId) {
    if (!confirm(`Remove ${MODELS[id].label} from browser? (~${MODELS[id].sizeMB} MB)`)) return
    setErr(null)
    setBusy(id)
    try {
      await deleteModel(id)
      if (active === id) setActive(null)
      setProgress((p) => ({ ...p, [id]: null }))
    } catch (e: unknown) {
      setErr(`Failed to remove ${MODELS[id].label}: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-xl font-semibold mb-1">AI models</h1>
      <p className="text-sm text-gray-600 mb-6">
        Models run entirely in your browser via WebGPU. Nothing leaves your device.
      </p>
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
                    ~{m.sizeMB} MB · status: {status}
                    {m.modelUrl && (
                      <>
                        {' · '}
                        <span className="font-mono">{m.modelUrl}</span>
                      </>
                    )}
                  </div>
                  {p && (
                    <div className="text-xs text-amber-700 mt-2">
                      <div>{p.text}</div>
                      {typeof p.progress === 'number' && (
                        <div className="w-full bg-amber-100 rounded h-1.5 mt-1 overflow-hidden">
                          <div
                            className="bg-amber-500 h-full transition-all"
                            style={{ width: `${Math.min(100, Math.round(p.progress * 100))}%` }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  {status !== 'ready' && (
                    <button
                      disabled={isBusy}
                      onClick={() => onDownload(id)}
                      className="px-3 py-1.5 text-sm rounded bg-primary text-white disabled:opacity-50"
                    >
                      {isBusy ? 'Working…' : 'Download'}
                    </button>
                  )}
                  {status === 'ready' && !isActive && (
                    <button
                      disabled={isBusy}
                      onClick={() => onUse(id)}
                      className="px-3 py-1.5 text-sm rounded border disabled:opacity-50"
                    >
                      Use
                    </button>
                  )}
                  <button
                    disabled={isBusy}
                    onClick={() => onRemove(id)}
                    className="px-3 py-1.5 text-sm rounded border border-red-200 text-red-600 disabled:opacity-50 hover:bg-red-50"
                  >
                    Remove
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
