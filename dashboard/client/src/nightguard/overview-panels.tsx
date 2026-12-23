'use client'

import { ArrowDown, ArrowUp, BarChart3, Box, FileText, Lock, ShieldCheck, Users, Workflow, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAgents, useQuality, useSystemStatus, type ApiError } from '@/lib/nightguard/api'
import { AGENT_ROSTER } from '@/lib/nightguard/agents'
import type { CycleStats } from '@/lib/nightguard/format'
import { formatNumber, titleCase, toneFor } from '@/lib/nightguard/format'
import { Panel, PanelHeader, PanelState, StatusDot, StatusPill, SuccessRing } from './primitives'

export function ExecutionHealth({ stats, error, isLoading }: { stats: CycleStats | null; error?: ApiError; isLoading: boolean }) {
  const delta =
    stats?.successRate != null && stats.previousSuccessRate != null
      ? Math.round((stats.successRate - stats.previousSuccessRate) * 10) / 10
      : null

  return (
    <Panel glow="blue" className="flex flex-col gap-4 p-5" aria-labelledby="exec-health-title">
      <PanelHeader icon={BarChart3} eyebrow="Execution health" title="Cycle Success Rate" id="exec-health-title" glow="blue" />
      <PanelState error={error} isLoading={isLoading} isEmpty={stats?.total === 0} emptyLabel="No cycles recorded yet" rows={3}>
        {stats && (
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:justify-between">
            <SuccessRing value={stats.successRate} />
            <div className="flex flex-col gap-3 text-sm">
              <span className="flex items-center gap-2 text-foreground">
                <span className="size-2 rounded-full bg-success" aria-hidden="true" />
                <span className="font-semibold text-success">{stats.succeeded}</span> Succeeded
              </span>
              <span className="flex items-center gap-2 text-foreground">
                <span className="size-2 rounded-full bg-danger" aria-hidden="true" />
                <span className="font-semibold text-danger">{stats.failed}</span> Failed
              </span>
              {delta !== null && (
                <span className={cn('flex items-center gap-1 text-xs', delta >= 0 ? 'text-success' : 'text-danger')}>
                  {delta >= 0 ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" />}
                  {delta >= 0 ? '+' : ''}
                  {delta}% <span className="text-muted-foreground">vs earlier cycles</span>
                </span>
              )}
            </div>
          </div>
        )}
      </PanelState>
    </Panel>
  )
}

export function QuickOverview({ stats }: { stats: CycleStats | null }) {
  const { data: status, error, isLoading } = useSystemStatus()
  const { data: quality } = useQuality()
  const gate = quality?.qualityGate ?? status?.qualityGate

  return (
    <Panel glow="violet" className="flex flex-col gap-3 p-5" aria-labelledby="quick-overview-title">
      <PanelHeader icon={Zap} eyebrow="Quick overview" id="quick-overview-title" glow="violet" />
      <PanelState error={error} isLoading={isLoading} rows={4}>
        <dl className="flex flex-col divide-y divide-border/60">
          <Row icon={Workflow} label="Scheduler Status">
            <StatusPill tone={toneFor(status?.scheduler?.status)} dot={false}>{titleCase(status?.scheduler?.status)}</StatusPill>
          </Row>
          <Row icon={ShieldCheck} label="Quality Gate">
            <StatusPill tone={toneFor(gate)} dot={false}>{titleCase(gate)}</StatusPill>
          </Row>
          <Row icon={Box} label="Total Runs">
            <span className="font-semibold tabular-nums text-foreground">{formatNumber(stats?.total ?? status?.omegaRuns)}</span>
          </Row>
          <Row icon={FileText} label="Reports">
            <span className="font-semibold tabular-nums text-foreground">{formatNumber(status?.reports)}</span>
          </Row>
        </dl>
      </PanelState>
    </Panel>
  )
}

function Row({ icon: Icon, label, children }: { icon: typeof Box; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-2.5 text-sm">
      <dt className="flex items-center gap-3 text-muted-foreground">
        <Icon className="size-4 text-violet" aria-hidden="true" />
        {label}
      </dt>
      <dd>{children}</dd>
    </div>
  )
}

export function NightCrew({ onOpen }: { onOpen: () => void }) {
  const { data: agents, error } = useAgents()
  const byId = new Map((agents ?? []).map((a) => [a.id.toLowerCase(), a]))
  const reported = AGENT_ROSTER.filter((a) => byId.has(a.id))
  const allReady = reported.length === AGENT_ROSTER.length && reported.every((a) => toneFor(byId.get(a.id)?.status) !== 'danger')

  let footer = 'Awaiting agent status from API'
  let footerTone: 'success' | 'warning' | 'muted' = 'muted'
  if (error) footer = error.status === 503 ? 'API not connected — agent status unavailable' : 'Unable to load agent status'
  else if (agents) {
    footer = allReady ? 'All agents are ready for duty' : `${reported.length} of ${AGENT_ROSTER.length} agents reporting`
    footerTone = allReady ? 'success' : 'warning'
  }

  return (
    <Panel glow="cyan" className="flex flex-col gap-4 p-5" aria-labelledby="night-crew-title">
      <PanelHeader
        icon={Users}
        eyebrow="The Night Crew"
        title={`${AGENT_ROSTER.length} Specialized Agents`}
        id="night-crew-title"
        action={
          <button type="button" onClick={onOpen} className="text-xs font-medium text-violet hover:text-cyan">
            Open workspace
          </button>
        }
      />
      <ul className="grid grid-cols-4 gap-3 sm:grid-cols-7">
        {AGENT_ROSTER.map((agent) => {
          const state = byId.get(agent.id)
          const tone = state ? toneFor(state.status) : 'muted'
          return (
            <li key={agent.id} className="group flex flex-col items-center gap-2 text-center">
              <div className={cn('relative', `ng-glow-${agent.glow}`)}>
                <div className="ng-hex grid size-12 place-items-center bg-[var(--glow)]/70 p-px transition-transform group-hover:scale-110">
                  <div className="ng-hex grid size-full place-items-center bg-card">
                    <agent.icon className="size-5 text-[var(--glow)]" aria-hidden="true" />
                  </div>
                </div>
                <span className="absolute -bottom-0.5 -right-0.5">
                  {agent.publishing ? (
                    <Lock className="size-3 text-warning" aria-label="Publishing disabled" />
                  ) : (
                    state && <StatusDot tone={tone} />
                  )}
                </span>
              </div>
              <span className="text-[11px] leading-tight text-foreground">{agent.name}</span>
            </li>
          )
        })}
      </ul>
      <div
        className={cn(
          'flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs',
          footerTone === 'success' && 'border-success/30 bg-success/5 text-foreground',
          footerTone === 'warning' && 'border-warning/30 bg-warning/5 text-foreground',
          footerTone === 'muted' && 'border-border bg-secondary/50 text-muted-foreground',
        )}
      >
        <StatusDot tone={footerTone} />
        {footer}
      </div>
    </Panel>
  )
}
