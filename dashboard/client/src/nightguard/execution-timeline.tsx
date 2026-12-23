'use client'

import { Clock, Hash } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { useCycles } from '@/lib/nightguard/api'
import { agentById } from '@/lib/nightguard/agents'
import { formatDateTime, formatDuration, formatNumber, shortId, titleCase, toneFor } from '@/lib/nightguard/format'
import type { Cycle } from '@/lib/nightguard/types'
import { Panel, PanelHeader, PanelState, StatusPill } from './primitives'

const FILTERS = ['all', 'succeeded', 'failed', 'running'] as const
type Filter = (typeof FILTERS)[number]

const DOT: Record<string, string> = {
  success: 'bg-success shadow-[0_0_10px_var(--ng-success)]',
  danger: 'bg-danger shadow-[0_0_10px_var(--ng-danger)]',
  info: 'bg-cyan shadow-[0_0_10px_var(--ng-cyan)]',
  warning: 'bg-warning shadow-[0_0_10px_var(--ng-warning)]',
  muted: 'bg-muted-foreground',
}

export function ExecutionTimeline() {
  const { data: cycles, error, isLoading } = useCycles()
  const [filter, setFilter] = useState<Filter>('all')

  const filtered = (cycles ?? []).filter((c) => {
    if (filter === 'all') return true
    const tone = toneFor(c.status)
    if (filter === 'succeeded') return tone === 'success'
    if (filter === 'failed') return tone === 'danger'
    return tone === 'info' || c.status.toLowerCase() === 'running'
  })

  return (
    <Panel glow="blue" className="flex flex-col gap-5 p-5 md:p-6" aria-labelledby="timeline-title">
      <PanelHeader
        icon={Clock}
        eyebrow="Execution timeline"
        title={cycles ? `${cycles.length} cycles recorded` : undefined}
        id="timeline-title"
        glow="blue"
        action={
          <div role="group" aria-label="Filter cycles" className="flex flex-wrap gap-1 rounded-lg border border-border bg-secondary/50 p-1">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={cn(
                  'rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors',
                  filter === f ? 'bg-violet/30 text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {f}
              </button>
            ))}
          </div>
        }
      />
      <PanelState error={error} isLoading={isLoading} isEmpty={filtered.length === 0} emptyLabel="No cycles match this filter" rows={5}>
        <ol className="relative flex flex-col gap-4 border-l border-border pl-6">
          {filtered.map((cycle) => (
            <TimelineItem key={cycle.id} cycle={cycle} />
          ))}
        </ol>
      </PanelState>
    </Panel>
  )
}

function TimelineItem({ cycle }: { cycle: Cycle }) {
  const tone = toneFor(cycle.status)
  const duration = formatDuration(cycle.startedAt, cycle.endedAt)
  return (
    <li className="relative">
      <span className={cn('absolute -left-[31px] top-4 size-2.5 rounded-full', DOT[tone])} aria-hidden="true" />
      <div className="rounded-xl border border-border bg-secondary/30 p-4 transition-colors hover:border-violet/50 hover:bg-secondary/60">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="font-semibold text-foreground">Cycle #{cycle.cycleNumber}</h3>
            <StatusPill tone={tone}>{titleCase(cycle.status)}</StatusPill>
            {cycle.disposition && (
              <StatusPill tone={toneFor(cycle.disposition)} dot={false}>
                {titleCase(cycle.disposition)}
              </StatusPill>
            )}
          </div>
          <span className="flex items-center gap-1 font-mono text-xs text-muted-foreground" title={cycle.runId ?? undefined}>
            <Hash className="size-3" aria-hidden="true" />
            {shortId(cycle.runId, 14)}
          </span>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-xs md:grid-cols-5">
          <Meta label="Started" value={formatDateTime(cycle.startedAt)} />
          <Meta label="Ended" value={formatDateTime(cycle.endedAt)} />
          <Meta label="Duration" value={duration ?? '—'} />
          <Meta label="Issues" value={formatNumber(cycle.issuesDetected)} />
         <Meta label="Repairs generated" value={formatNumber(cycle.repairsExecuted)} />
        </dl>
        {cycle.steps && cycle.steps.length > 0 && (
          <ol className="mt-4 flex flex-wrap items-center gap-2" aria-label="Agent steps">
            {cycle.steps.map((step, i) => {
              const def = agentById(step.agent)
              const Icon = def?.icon
              return (
                <li
                  key={`${step.agent}-${i}`}
                  title={step.summary ?? undefined}
                  className={cn(
                    'flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs',
                    toneFor(step.status) === 'danger' ? 'border-danger/40 text-danger' : 'border-border text-foreground',
                  )}
                >
                  {Icon && <Icon className="size-3 text-cyan" aria-hidden="true" />}
                  {def?.name ?? titleCase(step.agent)}
                  <span className="text-muted-foreground">· {titleCase(step.status)}</span>
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </li>
  )
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-foreground">{value}</dd>
    </div>
  )
}
