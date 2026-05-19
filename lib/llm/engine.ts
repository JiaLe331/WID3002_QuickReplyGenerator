'use client'

import {
  WebWorkerMLCEngine,
  type InitProgressReport,
  type AppConfig,
  prebuiltAppConfig,
  deleteModelAllInfoInCache,
  hasModelInCache,
} from '@mlc-ai/web-llm'
import { MODELS, modelIds, type ModelId } from './registry'

export type Status = 'not-downloaded' | 'downloading' | 'ready'

let engine: WebWorkerMLCEngine | null = null
const statuses: Record<ModelId, Status> = {
  base: 'not-downloaded',
  finetuned: 'not-downloaded',
}
let activeModel: ModelId | null = null
const progressCallbacks = new Set<(p: InitProgressReport) => void>()

function buildAppConfig(): AppConfig {
  const cfg: AppConfig = JSON.parse(JSON.stringify(prebuiltAppConfig))
  const ft = MODELS.finetuned
  if (ft.modelUrl && !cfg.model_list.find((m) => m.model_id === ft.mlcId)) {
    cfg.model_list.push({
      model: ft.modelUrl,
      model_id: ft.mlcId,
      model_lib: ft.modelLib!,
    })
  }
  return cfg
}

function ensureEngine(): WebWorkerMLCEngine {
  if (engine) return engine
  if (typeof window === 'undefined') {
    throw new Error('WebLLM engine can only be initialized in the browser')
  }
  const worker = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
  })
  engine = new WebWorkerMLCEngine(worker, {
    appConfig: buildAppConfig(),
  })
  engine.setInitProgressCallback((p: InitProgressReport) => {
    progressCallbacks.forEach((cb) => cb(p))
  })
  return engine
}

export async function loadModel(
  id: ModelId,
  onProgress?: (p: InitProgressReport) => void,
): Promise<void> {
  const e = ensureEngine()
  const cb = onProgress
  if (cb) progressCallbacks.add(cb)
  statuses[id] = 'downloading'
  try {
    await e.reload(MODELS[id].mlcId)
    statuses[id] = 'ready'
    activeModel = id
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('chatnow.activeModel', id)
    }
  } catch (err) {
    statuses[id] = 'not-downloaded'
    throw err
  } finally {
    if (cb) progressCallbacks.delete(cb)
  }
}

export async function unloadModel(): Promise<void> {
  if (!engine) return
  await engine.unload()
  if (activeModel) statuses[activeModel] = 'not-downloaded'
  activeModel = null
}

export async function deleteModel(id: ModelId): Promise<void> {
  if (activeModel === id) await unloadModel()
  await deleteModelAllInfoInCache(MODELS[id].mlcId)
  statuses[id] = 'not-downloaded'
}

export function getStatus(id: ModelId): Status {
  return statuses[id]
}

export function getActiveModel(): ModelId | null {
  return activeModel
}

export async function setActiveModel(
  id: ModelId,
  onProgress?: (p: InitProgressReport) => void,
): Promise<void> {
  await loadModel(id, onProgress)
}

/**
 * Refresh the per-model `statuses` map by asking WebLLM which models already
 * have weights in IndexedDB. Call from any page that wants accurate status
 * without forcing a load.
 */
export async function refreshCachedStatuses(): Promise<Record<ModelId, Status>> {
  for (const id of modelIds) {
    try {
      const cached = await hasModelInCache(MODELS[id].mlcId)
      if (cached && statuses[id] === 'not-downloaded') {
        statuses[id] = 'ready'
      }
    } catch {
      /* model not registered yet — ignore */
    }
  }
  return { ...statuses }
}

/**
 * On first call after page load, restore the last-active model from
 * localStorage IF its weights are still cached in the browser. Silent.
 * Idempotent — safe to call from every component mount.
 */
let bootstrapping: Promise<void> | null = null
export function bootstrapActiveModel(
  onProgress?: (p: InitProgressReport) => void,
): Promise<void> {
  if (activeModel) return Promise.resolve()
  if (bootstrapping) return bootstrapping
  if (typeof localStorage === 'undefined') return Promise.resolve()

  bootstrapping = (async () => {
    await refreshCachedStatuses()
    const remembered = localStorage.getItem('chatnow.activeModel') as ModelId | null
    // Prefer the remembered model if cached, else any cached model.
    const candidate =
      (remembered && statuses[remembered] === 'ready' && remembered) ||
      modelIds.find((id) => statuses[id] === 'ready')
    if (!candidate) {
      console.log('[engine.bootstrap] no cached model — user must Download from /settings/models')
      return
    }
    console.log('[engine.bootstrap] reloading cached model', candidate)
    try {
      await loadModel(candidate, onProgress)
    } catch (err) {
      console.error('[engine.bootstrap] reload failed', err)
    }
  })()
  bootstrapping.catch(() => { /* swallow */ }).finally(() => {
    bootstrapping = null
  })
  return bootstrapping
}

export async function openAIChat(
  body: Record<string, unknown>,
): Promise<unknown> {
  const e = ensureEngine()
  console.log('[engine.openAIChat] call', {
    activeModel,
    stream: body.stream,
    msgCount: Array.isArray(body.messages) ? (body.messages as unknown[]).length : 0,
    hasTools: Boolean(body.tools),
  })
  if (!activeModel) {
    throw new Error('No active model. Load one in Settings → Models.')
  }
  return e.chat.completions.create(
    body as unknown as Parameters<typeof e.chat.completions.create>[0],
  )
}
