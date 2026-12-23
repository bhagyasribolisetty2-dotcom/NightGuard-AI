
import { Lock, Network } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAgents, useCycles } from '@/lib/nightguard/api'
import { AGENT_ROSTER, agentById } from '@/lib/nightguard/agents'
import { formatDateTime, formatNumber, titleCase, toneFor } from '@/lib/nightguard/format'
import { Panel, PanelState, Skeleton, StatusPill } from './primitives'

export function AgentWorkspace() {
  const { data: agents, error, isLoading } = useAgents()
  const { data: cycles } = useCycles()
  const byId = new Map((agents ?? []).map((a) => [a.id.toLowerCase(), a]))
  const latestSteps = cycles?.[0]?.steps ?? []

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Panel glow="warning" className="p-4">
          <PanelState error={error}>{null}</PanelState>
        </Panel>
      )}

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {AGENT_ROSTER.map((agent, i) => {
          const state = byId.get(agent.id)
          const step = latestSteps.find((s) => agentById(s.agent)?.id === agent.id)
          const isSupervisor = agent.id === 'supervisor'
          const isPublisher = agent.publishing

          return (
            <li key={agent.id} className="ng-rise" style={{ animationDelay: `${i * 50}ms` }}>
              <Panel as="article" glow={agent.glow} hover className="flex h-full flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="ng-icon-tile size-12">
                      <agent.icon className="size-6" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-foreground">{agent.name}</h3>
                      <p className="text-xs uppercase tracking-wider text-muted-foreground">{agent.role}</p>
                    </div>
                  </div>

                  {isLoading ? (
                    <Skeleton className="h-5 w-16" />
                  ) : isPublisher ? (
                    <StatusPill tone="warning" dot={false}>
                      <Lock className="size-3" aria-hidden="true" /> Disabled
                    </StatusPill>
                  ) : isSupervisor ? (
                    <StatusPill tone="info" dot={false}>
                      <Network className="size-3" aria-hidden="true" /> Orchestrator
                    </StatusPill>
                  ) : (
                    <StatusPill tone={state ? toneFor(state.status) : 'muted'}>
                      {state ? titleCase(state.status) : 'No data'}
                    </StatusPill>
                  )}
                </div>

                <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
                  {agent.description}
                </p>

                {isPublisher && (
                  <p className="text-xs leading-relaxed text-amber-400">
                    Publishing is disabled by safety policy. Workflow execution does not authorize publishing.
                  </p>
                )}

                {isSupervisor && (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Coordinates the Omega workflow. It is the orchestrator, not a separately recorded worker node.
                  </p>
                )}

                <dl className="mt-auto grid grid-cols-2 gap-3 border-t border-border/60 pt-4 text-xs">
                  <div className="flex flex-col gap-1">
                    <dt className="text-muted-foreground">
                      {isPublisher ? 'Publishing status' : isSupervisor ? 'Execution type' : 'Successful steps'}
                    </dt>
                    <dd className="text-base font-semibold tabular-nums text-foreground">
  {isSupervisor
    ? 'Workflow-level'
    : isPublisher
      ? 'Disabled'
      : formatNumber(state?.tasksCompleted)}
</dd>
</div>

                  <div className="flex flex-col gap-1">
                    <dt className="text-muted-foreground">Last run</dt>
                    <dd className="text-foreground">
                      {isSupervisor ? 'Orchestration' : formatDateTime(state?.lastRunAt)}
                    </dd>
                  </div>

                  <div className="col-span-2 flex flex-col gap-1">
                    <dt className="text-muted-foreground">Last activity</dt>
                    <dd className={cn(
                      'text-foreground',
                      !state?.lastActivity && !step?.summary && !isPublisher && !isSupervisor && 'text-muted-foreground'
                    )}>
                      {isSupervisor
                        ? 'Coordinates the workflow and agent sequence'
                        : isPublisher
                          ? 'Publisher tool executed; actual publishing remains disabled'
                          : state?.lastActivity ?? step?.summary ?? 'No activity reported'}
                    </dd>
                  </div>
                </dl>
              </Panel>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

