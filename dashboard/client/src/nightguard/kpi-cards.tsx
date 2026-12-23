'use client'

import { AlertTriangle, CheckCircle2, Info, RefreshCcw, ShieldCheck, Wrench, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CycleStats } from '@/lib/nightguard/format'
import { formatNumber, percent } from '@/lib/nightguard/format'
import { Panel, Skeleton, Sparkline, type Glow } from './primitives'

interface Kpi {
  label: string
  value: number
  series: number[]
  icon: LucideIcon
  glow: Glow
  color: string
  badge?: number | null
}

export function KpiCards({ stats, isLoading, hasError }: { stats: CycleStats | null; isLoading: boolean; hasError: boolean }) {
  const kpis: Kpi[] = stats
    ? [
        { label: 'Total Cycles', value: stats.total, series: stats.series.total, icon: RefreshCcw, glow: 'violet', color: 'var(--ng-violet)' },
        { label: 'Succeeded', value: stats.succeeded, series: stats.series.succeeded, icon: CheckCircle2, glow: 'success', color: 'var(--ng-success)', badge: percent(stats.succeeded, stats.total) },
        { label: 'Failed', value: stats.failed, series: stats.series.failed, icon: AlertTriangle, glow: 'danger', color: 'var(--ng-danger)', badge: percent(stats.failed, stats.total) },
        { label: 'Issues Detected', value: stats.issues, series: stats.series.issues, icon: Info, glow: 'blue', color: 'var(--ng-blue)' },
        { label: 'Repairs Executed', value: stats.repairs, series: stats.series.repairs, icon: Wrench, glow: 'violet', color: 'var(--ng-violet)' },
        { label: 'Clean Cycles', value: stats.clean, series: stats.series.clean, icon: ShieldCheck, glow: 'success', color: 'var(--ng-success)' },
      ]
    : []

  const placeholders: Pick<Kpi, 'label' | 'icon' | 'glow'>[] = [
    { label: 'Total Cycles', icon: RefreshCcw, glow: 'violet' },
    { label: 'Succeeded', icon: CheckCircle2, glow: 'success' },
    { label: 'Failed', icon: AlertTriangle, glow: 'danger' },
    { label: 'Issues Detected', icon: Info, glow: 'blue' },
    { label: 'Repairs Executed', icon: Wrench, glow: 'violet' },
    { label: 'Clean Cycles', icon: ShieldCheck, glow: 'success' },
  ]

  return (
    <section aria-label="Key performance indicators" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6 md:gap-4">
      {stats
        ? kpis.map((kpi, i) => <KpiCard key={kpi.label} kpi={kpi} index={i} />)
        : placeholders.map(({ label, icon: Icon, glow }) => (
            <Panel key={label} as="article" glow={glow} className="flex flex-col gap-3 p-4">
              <div className="flex items-center gap-3">
                <div className="ng-icon-tile size-10">
                  <Icon className="size-5" aria-hidden="true" />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">{label}</span>
                  {isLoading ? <Skeleton className="h-6 w-10" /> : <span className="text-2xl font-semibold text-muted-foreground">—</span>}
                </div>
              </div>
              {hasError && <span className="text-[11px] text-muted-foreground">Awaiting API data</span>}
            </Panel>
          ))}
    </section>
  )
}

function KpiCard({ kpi, index }: { kpi: Kpi; index: number }) {
  const { label, value, series, icon: Icon, glow, color, badge } = kpi
  return (
    <Panel as="article" glow={glow} hover className="ng-rise flex flex-col gap-2 p-4" >
      <div className="ng-rise flex items-center gap-3" style={{ animationDelay: `${index * 60}ms` }}>
        <div className="ng-icon-tile size-10 shrink-0">
          <Icon className="size-5" aria-hidden="true" />
        </div>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-xs text-muted-foreground">{label}</span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-foreground">{formatNumber(value)}</span>
            {badge !== undefined && badge !== null && (
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                  glow === 'danger' ? 'bg-danger/15 text-danger' : 'bg-success/15 text-success',
                )}
              >
                {badge}%
              </span>
            )}
          </div>
        </div>
      </div>
      <Sparkline values={series} color={color} />
    </Panel>
  )
}
