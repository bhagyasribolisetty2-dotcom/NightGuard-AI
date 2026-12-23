'use client'

import { Bug, Copy, Flame, Gauge, ShieldAlert, ShieldCheck, Sparkles, Timer, Wrench, type LucideIcon } from 'lucide-react'
import { useQuality } from '@/lib/nightguard/api'
import { agentById } from '@/lib/nightguard/agents'
import { formatNumber, titleCase, toneFor } from '@/lib/nightguard/format'
import { Panel, PanelHeader, PanelState, StatusPill, type Glow } from './primitives'

function formatDebt(minutes?: number | null) {
  if (minutes == null) return '—'
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  return h < 24 ? `${h}h ${minutes % 60}m` : `${Math.floor(h / 8)}d ${h % 8}h`
}

export function QualityRepair() {
  const { data, error, isLoading } = useQuality()
  const gateTone = toneFor(data?.qualityGate)

  const metrics: { label: string; value: string; icon: LucideIcon; glow: Glow; progress?: number | null }[] = [
    { label: 'Bugs', value: formatNumber(data?.bugs), icon: Bug, glow: 'danger' },
    { label: 'Vulnerabilities', value: formatNumber(data?.vulnerabilities), icon: ShieldAlert, glow: 'warning' },
    { label: 'Code Smells', value: formatNumber(data?.codeSmells), icon: Sparkles, glow: 'violet' },
    { label: 'Security Hotspots', value: formatNumber(data?.securityHotspots), icon: Flame, glow: 'warning' },
    { label: 'Coverage', value: formatNumber(data?.coverage, '%'), icon: Gauge, glow: 'success', progress: data?.coverage },
    { label: 'Duplications', value: formatNumber(data?.duplications, '%'), icon: Copy, glow: 'blue', progress: data?.duplications },
    { label: 'Technical Debt', value: formatDebt(data?.technicalDebtMinutes), icon: Timer, glow: 'cyan' },
  ]
  const repairs = data?.repairs ?? []

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 xl:grid-cols-12">
        <Panel glow={gateTone === 'danger' ? 'danger' : 'success'} className="flex flex-col justify-between gap-4 p-5 xl:col-span-4" aria-labelledby="gate-title">
          <PanelHeader icon={ShieldCheck} eyebrow="Quality gate" id="gate-title" glow={gateTone === 'danger' ? 'danger' : 'success'} />
          <PanelState error={error} isLoading={isLoading} rows={2}>
            <div className="flex items-center gap-4">
              <div className={`ng-icon-tile size-16 ${gateTone === 'danger' ? 'ng-glow-danger' : 'ng-glow-success'}`}>
                <ShieldCheck className="size-8" aria-hidden="true" />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-3xl font-semibold text-foreground">{titleCase(data?.qualityGate)}</span>
                <span className="text-sm text-muted-foreground">Latest SonarQube analysis</span>
              </div>
            </div>
          </PanelState>
        </Panel>

        <section aria-label="Quality metrics" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:col-span-8 xl:grid-cols-4">
          {metrics.map(({ label, value, icon: Icon, glow, progress }) => (
            <Panel key={label} as="article" glow={glow} hover className="flex flex-col gap-3 p-4">
              <div className="flex items-center gap-2">
                <div className="ng-icon-tile size-8">
                  <Icon className="size-4" aria-hidden="true" />
                </div>
                <span className="text-xs text-muted-foreground">{label}</span>
              </div>
              <span className="text-2xl font-semibold tabular-nums text-foreground">{isLoading ? '…' : value}</span>
              {progress != null && (
                <div className="h-1.5 overflow-hidden rounded-full bg-secondary" role="presentation">
                  <div className="h-full rounded-full bg-[var(--glow)]" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
                </div>
              )}
            </Panel>
          ))}
        </section>
      </div>

      <Panel glow="blue" className="flex flex-col gap-3 p-5" aria-label="Analysis and safety details">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="text-xs text-muted-foreground">Sonar analysis</span>
            <p className="font-medium text-foreground">
              {data?.analysisAvailable == null ? 'Unknown' : data.analysisAvailable ? 'Available' : 'Unavailable'}
            </p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">Failed conditions</span>
            <p className="font-medium text-foreground">{formatNumber(data?.failedConditionsCount)}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">Repair assessment</span>
            <p className="font-medium text-foreground">{data?.repairStatus ?? 'Unknown'}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">Local verification</span>
            <p className="font-medium text-foreground">{titleCase(data?.localVerification)}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">Tool calls</span>
            <p className="font-medium text-foreground">{formatNumber(data?.toolCalls)}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">Denied tool calls</span>
            <p className="font-medium text-foreground">{formatNumber(data?.deniedToolCalls)}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">Estimated Tirion cost</span>
            <p className="font-medium text-foreground">
              {data?.estimatedTirionUsd == null ? '—' : `$${data.estimatedTirionUsd.toFixed(4)}`}
            </p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">Merge permission</span>
            <p className="font-medium text-foreground">
              {data?.mergeAllowed == null ? 'Unknown' : data.mergeAllowed ? 'Allowed' : 'Not allowed'}
            </p>
          </div>
        </div>
      </Panel>

      <Panel glow="violet" className="flex flex-col gap-4 p-5" aria-labelledby="repairs-title">
        <PanelHeader icon={Wrench} eyebrow="Repair history" title={data ? `${repairs.length} records` : undefined} id="repairs-title" glow="violet" />
        <PanelState error={error} isLoading={isLoading} isEmpty={repairs.length === 0}emptyLabel="No repair records are available yet" >
          <div className="ng-scroll overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pr-4 font-medium">File</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Rule</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Severity</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Agent</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Cycle</th>
                  <th scope="col" className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {repairs.map((r) => (
                  <tr key={r.id} className="border-b border-border/50 last:border-0 hover:bg-secondary/40">
                    <td className="max-w-72 truncate py-2.5 pr-4 font-mono text-xs text-foreground" title={r.file}>{r.file}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-muted-foreground">{r.rule ?? '—'}</td>
                    <td className="py-2.5 pr-4 text-muted-foreground">{titleCase(r.severity)}</td>
                    <td className="py-2.5 pr-4 text-foreground">{agentById(r.agent)?.name ?? titleCase(r.agent)}</td>
                    <td className="py-2.5 pr-4 text-muted-foreground">{r.cycleNumber != null ? `#${r.cycleNumber}` : '—'}</td>
                    <td className="py-2.5"><StatusPill tone={toneFor(r.status)}>{titleCase(r.status)}</StatusPill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PanelState>
      </Panel>
    </div>
  )
}
