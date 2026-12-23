import type { Cycle } from './types'

export type Tone = 'success' | 'danger' | 'warning' | 'info' | 'muted'

const SUCCESS = ['running', 'healthy', 'active', 'passed', 'pass', 'ok', 'online', 'ready', 'succeeded', 'success', 'clean', 'completed', 'verified', 'applied']
const DANGER = ['failed', 'fail', 'error', 'down', 'offline', 'unhealthy', 'rejected']
const WARNING = ['degraded', 'warning', 'queued', 'pending', 'paused', 'idle', 'skipped']
const INFO = ['in_progress', 'in-progress', 'executing', 'working', 'repair executed']

export function toneFor(status?: string | null): Tone {
  if (!status) return 'muted'
  const s = status.toLowerCase()
  if (INFO.includes(s)) return 'info'
  if (SUCCESS.includes(s)) return 'success'
  if (DANGER.includes(s)) return 'danger'
  if (WARNING.includes(s)) return 'warning'
  return 'muted'
}

export function titleCase(value?: string | null) {
  if (!value) return '—'
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

export function formatDateTime(value?: string | null) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
  return `${date} • ${time}`
}

export function formatDuration(start?: string | null, end?: string | null) {
  if (!start || !end) return null
  const ms = new Date(end).getTime() - new Date(start).getTime()
  if (!Number.isFinite(ms) || ms < 0) return null
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

export function shortId(value?: string | null, length = 10) {
  if (!value) return '—'
  return value.length > length ? `${value.slice(0, length)}…` : value
}

export function formatNumber(value?: number | null, suffix = '') {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  return `${value.toLocaleString('en-US')}${suffix}`
}

export function percent(part: number, total: number) {
  if (!total) return null
  return Math.round((part / total) * 1000) / 10
}

export function isSafeUrl(url?: string | null) {
  if (!url) return false
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

export interface CycleStats {
  total: number
  succeeded: number
  failed: number
  issues: number
  repairs: number
  clean: number
  successRate: number | null
  previousSuccessRate: number | null
  series: {
    total: number[]
    succeeded: number[]
    failed: number[]
    issues: number[]
    repairs: number[]
    clean: number[]
  }
}

const isClean = (c: Cycle) => c.disposition?.toLowerCase() === 'clean'
const isSucceeded = (c: Cycle) => toneFor(c.status) === 'success'
const isFailed = (c: Cycle) => toneFor(c.status) === 'danger'

export function computeCycleStats(cycles: Cycle[], window = 12): CycleStats {
  const chronological = [...cycles].sort((a, b) => a.cycleNumber - b.cycleNumber)
  const recent = chronological.slice(-window)

  const succeeded = cycles.filter(isSucceeded).length
  const failed = cycles.filter(isFailed).length
  const finished = succeeded + failed

  const half = Math.floor(chronological.length / 2)
  const prev = chronological.slice(0, half)
  const prevFinished = prev.filter((c) => isSucceeded(c) || isFailed(c)).length

  let acc = { t: 0, s: 0, f: 0, i: 0, r: 0, c: 0 }
  const base = chronological.slice(0, chronological.length - recent.length)
  for (const c of base) {
    acc = {
      t: acc.t + 1,
      s: acc.s + (isSucceeded(c) ? 1 : 0),
      f: acc.f + (isFailed(c) ? 1 : 0),
      i: acc.i + (c.issuesDetected ?? 0),
      r: acc.r + (c.repairsExecuted ?? 0),
      c: acc.c + (isClean(c) ? 1 : 0),
    }
  }
  const series: CycleStats['series'] = { total: [], succeeded: [], failed: [], issues: [], repairs: [], clean: [] }
  for (const c of recent) {
    acc = {
      t: acc.t + 1,
      s: acc.s + (isSucceeded(c) ? 1 : 0),
      f: acc.f + (isFailed(c) ? 1 : 0),
      i: acc.i + (c.issuesDetected ?? 0),
      r: acc.r + (c.repairsExecuted ?? 0),
      c: acc.c + (isClean(c) ? 1 : 0),
    }
    series.total.push(acc.t)
    series.succeeded.push(acc.s)
    series.failed.push(acc.f)
    series.issues.push(acc.i)
    series.repairs.push(acc.r)
    series.clean.push(acc.c)
  }

  return {
    total: cycles.length,
    succeeded,
    failed,
    issues: cycles.reduce((sum, c) => sum + (c.issuesDetected ?? 0), 0),
    repairs: cycles.reduce((sum, c) => sum + (c.repairsExecuted ?? 0), 0),
    clean: cycles.filter(isClean).length,
    successRate: percent(succeeded, finished),
    previousSuccessRate: half >= 2 ? percent(prev.filter(isSucceeded).length, prevFinished) : null,
    series,
  }
}
