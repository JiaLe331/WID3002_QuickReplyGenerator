'use client'

import { MODELS, modelIds, SERVER_BASE_URL, type ModelId } from './registry'

export type Status = 'unknown' | 'unreachable' | 'ready' | 'loading'

export interface InitProgress {
  text: string
  stage?: string
}

const statuses: Record<ModelId, Status> = {
  base: 'unknown',
  finetuned: 'unknown',
}
let activeModel: ModelId | null = null
const progressCallbacks = new Set<(p: InitProgress) => void>()

function emit(p: InitProgress): void {
  progressCallbacks.forEach((cb) => cb(p))
}

/** Ping the mlx-lm FastAPI server. Updates statuses from /v1/models. */
async function pingServer(): Promise<boolean> {
  try {
    const res = await fetch(`${SERVER_BASE_URL}/v1/models`, {
      cache: 'no-store',
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = (await res.json()) as { data?: { id: string }[] }
    const available = new Set((body.data || []).map((m) => m.id))
    for (const id of modelIds) {
      statuses[id] = available.has(MODELS[id].serverModelId) ? 'ready' : 'unreachable'
    }
    return true
  } catch (err) {
    console.warn('[engine] server unreachable', err)
    for (const id of modelIds) statuses[id] = 'unreachable'
    return false
  }
}

export async function loadModel(
  id: ModelId,
  onProgress?: (p: InitProgress) => void,
): Promise<void> {
  const cb = onProgress
  if (cb) progressCallbacks.add(cb)
  emit({ text: `Pinging mlx server at ${SERVER_BASE_URL}…`, stage: 'ping' })
  statuses[id] = 'loading'
  try {
    const ok = await pingServer()
    if (!ok) {
      throw new Error(
        `mlx server at ${SERVER_BASE_URL} unreachable. Start it: cd backend && ./serve.sh`,
      )
    }
    if ((statuses[id] as Status) !== 'ready') {
      throw new Error(`server reachable but ${MODELS[id].label} not loaded`)
    }
    activeModel = id
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('chatnow.activeModel', id)
    }
    emit({ text: `${MODELS[id].label} ready`, stage: 'ready' })
  } finally {
    if (cb) progressCallbacks.delete(cb)
  }
}

export async function unloadModel(): Promise<void> {
  // No-op for the HTTP backend: the server keeps both models warm in RAM.
  activeModel = null
}

export async function deleteModel(_id: ModelId): Promise<void> {
  // Server-side load — the frontend can't evict.
  activeModel = null
}

export function getStatus(id: ModelId): Status {
  return statuses[id]
}

export function getActiveModel(): ModelId | null {
  return activeModel
}

export async function setActiveModel(
  id: ModelId,
  onProgress?: (p: InitProgress) => void,
): Promise<void> {
  await loadModel(id, onProgress)
}

export async function refreshCachedStatuses(): Promise<Record<ModelId, Status>> {
  await pingServer()
  return { ...statuses }
}

let bootstrapping: Promise<void> | null = null
export function bootstrapActiveModel(
  onProgress?: (p: InitProgress) => void,
): Promise<void> {
  if (activeModel) return Promise.resolve()
  if (bootstrapping) return bootstrapping
  if (typeof localStorage === 'undefined') return Promise.resolve()

  bootstrapping = (async () => {
    const remembered = localStorage.getItem('chatnow.activeModel') as ModelId | null
    const candidate = remembered && modelIds.includes(remembered) ? remembered : 'finetuned'
    try {
      await loadModel(candidate, onProgress)
    } catch (err) {
      console.error('[engine.bootstrap] failed', err)
    }
  })()
  bootstrapping
    .catch(() => {})
    .finally(() => {
      bootstrapping = null
    })
  return bootstrapping
}
