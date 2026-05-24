'use client'

import { useCallback, useEffect, useState } from 'react'
import { BarChart2, RefreshCw, Trash2, TrendingUp, Zap, Award, Users } from 'lucide-react'
import { getEntries, clearEntries, type EvalEntry } from '@/lib/eval/store'

const PRESET_USERS = ['Jia Le', 'Zi Yang', 'Shi Han', 'Hao Wen']

function timeAgo(iso: string): string {
  const secs = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (secs < 60) return `${secs}s ago`
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function pct(num: number, den: number): number {
  if (den === 0) return 0
  return Math.round((num / den) * 100)
}

function ModelBadge({ model }: { model: string }) {
  return model === 'finetuned' ? (
    <span className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-200">
      fine-tuned
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 ring-1 ring-inset ring-gray-200">
      base
    </span>
  )
}

function StatCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode
  label: string
  value: string
  sub?: string
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-3 text-gray-400">
        {icon}
        <span className="text-xs font-medium uppercase tracking-wider">{label}</span>
      </div>
      <div className="text-2xl font-bold text-gray-900">{value}</div>
      {sub && <div className="text-xs text-gray-400 mt-0.5">{sub}</div>}
    </div>
  )
}

export default function EvalPage() {
  const [entries, setEntries] = useState<EvalEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [clearing, setClearing] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setEntries(await getEntries())
    } catch {
      /* silently fail */
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // ── derived metrics ──────────────────────────────────────────────────────────
  const total = entries.length
  const accepted = entries.filter((e) => e.selected_index !== null)
  const ignoredEntries = entries.filter((e) => e.selected_index === null && !e.regenerated)
  const regenEntries = entries.filter((e) => e.regenerated)

  const baseEntries = entries.filter((e) => e.model === 'base')
  const ftEntries = entries.filter((e) => e.model === 'finetuned')
  const baseAccepted = baseEntries.filter((e) => e.selected_index !== null)
  const ftAccepted = ftEntries.filter((e) => e.selected_index !== null)
  const baseRate = pct(baseAccepted.length, baseEntries.length)
  const ftRate = pct(ftAccepted.length, ftEntries.length)

  let topModel = '—'
  if (baseEntries.length > 0 && ftEntries.length > 0) {
    topModel = ftRate >= baseRate ? 'Fine-tuned' : 'Base'
  } else if (ftEntries.length > 0) {
    topModel = 'Fine-tuned'
  } else if (baseEntries.length > 0) {
    topModel = 'Base'
  }

  const slotCounts = [0, 1, 2].map((i) => accepted.filter((e) => e.selected_index === i).length)
  const totalAccepted = accepted.length

  async function handleClear() {
    if (!confirm('Clear all evaluation data? This cannot be undone.')) return
    setClearing(true)
    try {
      await clearEntries()
      setEntries([])
    } finally {
      setClearing(false)
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm shadow-blue-500/30 flex-shrink-0">
          <BarChart2 className="h-5 w-5" />
        </div>
        <div className="flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">Model Evaluation</h1>
          <p className="text-sm text-gray-500">Track suggestion acceptance across models</p>
        </div>
        {total > 0 && (
          <div className="hidden sm:flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-600 shadow-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
            {total} session{total !== 1 ? 's' : ''} recorded
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400">
          <RefreshCw className="h-5 w-5 animate-spin mr-2" />
          Loading…
        </div>
      ) : total === 0 ? (
        /* Empty state */
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white/50 py-20 text-center">
          <BarChart2 className="h-10 w-10 text-gray-200 mb-3" />
          <div className="text-sm font-medium text-gray-700">No evaluation data yet</div>
          <div className="text-xs text-gray-400 mt-1 max-w-xs">
            Open a chat — suggestions will be tracked automatically as you interact with them.
          </div>
        </div>
      ) : (
        <>
          {/* ── 4 Stat cards ─────────────────────────────────────────────────── */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatCard
              icon={<Zap className="h-3.5 w-3.5" />}
              label="Total Sessions"
              value={String(total)}
              sub="suggestion batches shown"
            />
            <StatCard
              icon={<TrendingUp className="h-3.5 w-3.5" />}
              label="Acceptance Rate"
              value={`${pct(accepted.length, total)}%`}
              sub={`${accepted.length} of ${total} selected`}
            />
            <StatCard
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              label="Regen Rate"
              value={`${pct(regenEntries.length, total)}%`}
              sub={`${regenEntries.length} regenerated`}
            />
            <StatCard
              icon={<Award className="h-3.5 w-3.5" />}
              label="Top Model"
              value={topModel}
              sub="by acceptance rate"
            />
          </div>

          {/* ── Model comparison ─────────────────────────────────────────────── */}
          <div>
            <h2 className="text-xs font-semibold text-gray-400 mb-3 uppercase tracking-wider">
              Model Comparison
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(
                [
                  {
                    key: 'base',
                    label: 'Base Model',
                    rate: baseRate,
                    acc: baseAccepted.length,
                    tot: baseEntries.length,
                    barColor: 'bg-gray-400',
                    trackColor: 'bg-gray-100',
                    ring: 'border-gray-200',
                  },
                  {
                    key: 'finetuned',
                    label: 'Fine-tuned LoRA',
                    rate: ftRate,
                    acc: ftAccepted.length,
                    tot: ftEntries.length,
                    barColor: 'bg-[#2B7FFF]',
                    trackColor: 'bg-blue-100',
                    ring: 'border-blue-200 ring-1 ring-blue-100',
                  },
                ] as const
              ).map((m) => (
                <div key={m.key} className={`rounded-2xl border bg-white p-5 shadow-sm ${m.ring}`}>
                  <div className="flex items-center justify-between mb-4">
                    <div className="text-sm font-semibold text-gray-800">{m.label}</div>
                    <ModelBadge model={m.key} />
                  </div>
                  {m.tot === 0 ? (
                    <div className="py-4 text-center">
                      <div className="text-3xl font-bold text-gray-200 mb-1">—</div>
                      <div className="text-xs text-gray-400">No data yet</div>
                      <div className="text-xs text-gray-400 mt-1">
                        Switch to this model in Settings → Models to collect data
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="text-4xl font-bold text-gray-900 mb-1">{m.rate}%</div>
                      <div className="text-xs text-gray-400 mb-3">
                        {m.acc} accepted / {m.tot} sessions
                      </div>
                      <div className={`h-2.5 w-full rounded-full ${m.trackColor} overflow-hidden`}>
                        <div
                          className={`h-full rounded-full ${m.barColor} transition-all duration-700`}
                          style={{ width: `${m.rate}%` }}
                        />
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* ── Outcome breakdown ────────────────────────────────────────────── */}
          <div>
            <h2 className="text-xs font-semibold text-gray-400 mb-3 uppercase tracking-wider">
              Outcome Breakdown
            </h2>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-green-200 bg-green-50 p-4">
                <div className="text-xs font-medium text-green-700 mb-1">Accepted</div>
                <div className="text-2xl font-bold text-green-900">{accepted.length}</div>
                <div className="text-xs text-green-600 mt-0.5">
                  {pct(accepted.length, total)}% of sessions
                </div>
              </div>
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
                <div className="text-xs font-medium text-gray-500 mb-1">Ignored</div>
                <div className="text-2xl font-bold text-gray-700">{ignoredEntries.length}</div>
                <div className="text-xs text-gray-400 mt-0.5">
                  {pct(ignoredEntries.length, total)}% of sessions
                </div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <div className="text-xs font-medium text-amber-700 mb-1">Regenerated</div>
                <div className="text-2xl font-bold text-amber-900">{regenEntries.length}</div>
                <div className="text-xs text-amber-600 mt-0.5">
                  {pct(regenEntries.length, total)}% of sessions
                </div>
              </div>
            </div>
          </div>

          {/* ── Position preference ──────────────────────────────────────────── */}
          {totalAccepted > 0 && (
            <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-semibold text-gray-400 mb-4 uppercase tracking-wider">
                Which Slot Gets Picked?
              </h2>
              <div className="space-y-3">
                {slotCounts.map((count, i) => {
                  const slotPct = pct(count, totalAccepted)
                  return (
                    <div key={i} className="flex items-center gap-3">
                      <div className="w-14 text-sm font-medium text-gray-600 flex-shrink-0">
                        Slot {i + 1}
                      </div>
                      <div className="flex-1 h-2.5 rounded-full bg-gray-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#2B7FFF] transition-all duration-700"
                          style={{ width: `${slotPct}%` }}
                        />
                      </div>
                      <div className="w-20 text-right text-xs text-gray-500 flex-shrink-0">
                        {slotPct}%{' '}
                        <span className="text-gray-300">({count})</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* ── Per-user acceptance ──────────────────────────────────────────── */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="text-xs font-semibold text-gray-400 mb-4 uppercase tracking-wider flex items-center gap-2">
              <Users className="h-3.5 w-3.5" />
              Per-User Acceptance
            </h2>
            <div className="space-y-3">
              {PRESET_USERS.map((name) => {
                const userEntries = entries.filter((e) => e.reply_as === name)
                const userAccepted = userEntries.filter((e) => e.selected_index !== null)
                const rate = pct(userAccepted.length, userEntries.length)
                return (
                  <div key={name} className="flex items-center gap-3">
                    <div className="w-20 text-sm font-medium text-gray-700 truncate flex-shrink-0">
                      {name}
                    </div>
                    <div className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden">
                      {userEntries.length > 0 && (
                        <div
                          className="h-full rounded-full bg-[#2B7FFF] transition-all duration-700"
                          style={{ width: `${rate}%` }}
                        />
                      )}
                    </div>
                    <div className="w-24 text-right text-xs text-gray-500 flex-shrink-0">
                      {userEntries.length === 0 ? (
                        <span className="text-gray-300">no data</span>
                      ) : (
                        <>
                          {rate}%{' '}
                          <span className="text-gray-300">
                            ({userAccepted.length}/{userEntries.length})
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* ── Recent log ───────────────────────────────────────────────────── */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100">
              <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                Recent Sessions
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    {['Time', 'Model', 'User', 'Suggestions', 'Outcome'].map((h) => (
                      <th
                        key={h}
                        className="px-4 py-2.5 text-left text-xs font-medium text-gray-400 uppercase tracking-wider whitespace-nowrap"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {entries.slice(0, 20).map((entry) => (
                    <tr key={entry.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3 text-xs text-gray-400 whitespace-nowrap">
                        {timeAgo(entry.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <ModelBadge model={entry.model} />
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">
                        {entry.reply_as}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {entry.suggestions.map((s, i) => (
                            <span
                              key={i}
                              title={s}
                              className={`inline-block rounded-full px-2 py-0.5 text-xs max-w-[110px] truncate ${
                                entry.selected_index === i
                                  ? 'bg-[#2B7FFF] text-white'
                                  : 'bg-gray-100 text-gray-500'
                              }`}
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {entry.selected_index !== null ? (
                          <span className="inline-flex items-center rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700 ring-1 ring-inset ring-green-200">
                            Accepted #{entry.selected_index + 1}
                          </span>
                        ) : entry.regenerated ? (
                          <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-inset ring-amber-200">
                            Regenerated
                          </span>
                        ) : (
                          <span className="text-xs italic text-gray-400">Ignored</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Footer controls */}
      <div className="flex items-center justify-between pt-2 pb-6">
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors shadow-sm"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
        {total > 0 && (
          <button
            onClick={handleClear}
            disabled={clearing}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-red-500 hover:bg-red-50 disabled:opacity-50 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {clearing ? 'Clearing…' : 'Clear all data'}
          </button>
        )}
      </div>
    </div>
  )
}
