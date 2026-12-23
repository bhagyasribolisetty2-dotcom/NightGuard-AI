'use client'

import { ArrowRight, Clock } from 'lucide-react'
import type { ApiError } from '@/lib/nightguard/api'
import type { Cycle } from '@/lib/nightguard/types'
import { formatDateTime, shortId, titleCase, toneFor } from '@/lib/nightguard/format'
import { cn } from '@/lib/utils'
import { Panel, PanelHeader, PanelState, StatusPill } from './primitives'

export function RecentCycles({
  cycles,
  error,
  isLoading,
  limit = 5,
  onViewAll,
}: {
  cycles?: Cycle[]
  error?: ApiError
  isLoading: boolean
  limit?: number
  onViewAll: () => void
}) {
  const rows = (cycles ?? []).slice(0, limit)

  return (
    <Panel glow="violet" className="flex flex-col gap-4 p-5" aria-labelledby="recent-cycles-title">
      <PanelHeader
        icon={Clock}
        eyebrow="Recent nightshift cycles"
        id="recent-cycles-title"
        glow="violet"
        action={
          <button type="button" onClick={onViewAll} className="flex items-center gap-1 text-xs font-medium text-violet hover:text-cyan">
            View Full Timeline <ArrowRight className="size-3" aria-hidden="true" />
          </button>
        }
      />
      <PanelState error={error} isLoading={isLoading} isEmpty={rows.length === 0} emptyLabel="No cycles recorded yet">
        <div className="ng-scroll overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-4 font-medium">Cycle #</th>
                <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                <th scope="col" className="py-2 pr-4 font-medium">Started</th>
                <th scope="col" className="py-2 pr-4 font-medium">Ended</th>
                <th scope="col" className="py-2 pr-4 font-medium">Disposition</th>
                <th scope="col" className="py-2 font-medium">Run ID</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((cycle) => (
                <CycleRow key={cycle.id} cycle={cycle} />
              ))}
            </tbody>
          </table>
        </div>
      </PanelState>
    </Panel>
  )
}

export function CycleRow({ cycle }: { cycle: Cycle }) {
  const dispositionTone = toneFor(cycle.disposition)
  return (
    <tr className="border-b border-border/50 transition-colors last:border-0 hover:bg-secondary/40">
      <td className="py-2.5 pr-4 font-medium text-foreground">#{cycle.cycleNumber}</td>
      <td className="py-2.5 pr-4">
        <StatusPill tone={toneFor(cycle.status)}>{titleCase(cycle.status)}</StatusPill>
      </td>
      <td className="py-2.5 pr-4 text-muted-foreground">{formatDateTime(cycle.startedAt)}</td>
      <td className="py-2.5 pr-4 text-muted-foreground">{formatDateTime(cycle.endedAt)}</td>
      <td
        className={cn(
          'py-2.5 pr-4 font-medium',
          dispositionTone === 'success' && 'text-success',
          dispositionTone === 'danger' && 'text-danger',
          dispositionTone === 'info' && 'text-cyan',
          (dispositionTone === 'warning' || dispositionTone === 'muted') && 'text-foreground',
        )}
      >
        {titleCase(cycle.disposition)}
      </td>
      <td className="py-2.5 font-mono text-xs text-muted-foreground" title={cycle.runId ?? undefined}>
        {shortId(cycle.runId, 12)}
      </td>
    </tr>
  )
}
