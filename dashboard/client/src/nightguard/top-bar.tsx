'use client'

import { GitBranch, Play, RefreshCw, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { useRefreshAll, useSystemStatus } from '@/lib/nightguard/api'
import { shortId, titleCase, toneFor } from '@/lib/nightguard/format'
import { StatusDot } from './primitives'

export function TopBar({ title, subtitle, icon: Icon }: { title: string; subtitle: string; icon: LucideIcon }) {
  const { data: status, error } = useSystemStatus()
  const refreshAll = useRefreshAll()
  const [refreshing, setRefreshing] = useState(false)

  const schedulerTone = error ? 'muted' : toneFor(status?.scheduler?.status)
  const schedulerLabel = error ? 'Scheduler unknown' : status ? `Scheduler ${titleCase(status.scheduler?.status)}` : 'Scheduler…'

  async function handleRefresh() {
    setRefreshing(true)
    try {
      await refreshAll()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <header className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
          NightGuard AI <span className="mx-1 text-border">/</span>
          <span className="text-violet">{title}</span>
        </p>
        <div className="flex items-center gap-3">
          <Icon className="size-7 text-violet drop-shadow-[0_0_8px_var(--ng-violet)]" aria-hidden="true" />
          <div>
            <h1 className="text-balance text-2xl font-semibold text-foreground md:text-3xl">{title}</h1>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-stretch gap-3">
        <div className="ng-panel ng-glow-success flex items-center gap-2 px-4 py-2 text-sm text-foreground">
          <StatusDot tone={schedulerTone} />
          {schedulerLabel}
        </div>
        <div className="ng-panel flex min-w-0 items-center divide-x divide-border text-sm">
          <Meta icon={GitBranch} label="Branch" value={status?.branch ?? '—'} />
          <Meta icon={Play} label="Session" value={shortId(status?.sessionId, 8)} mono />
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="ng-panel ng-panel-hover ng-glow-violet flex items-center gap-2 px-4 py-2 text-sm font-medium text-foreground disabled:opacity-70"
        >
          <RefreshCw className={cn('size-4 text-violet', refreshing && 'animate-spin')} aria-hidden="true" />
          Refresh
        </button>
      </div>
    </header>
  )
}

function Meta({ icon: Icon, label, value, mono }: { icon: LucideIcon; label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2 px-4 py-2">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="flex min-w-0 flex-col">
        <span className="text-[11px] text-muted-foreground">{label}</span>
        <span className={cn('max-w-48 truncate text-xs text-foreground', mono && 'font-mono')}>{value}</span>
      </div>
    </div>
  )
}
