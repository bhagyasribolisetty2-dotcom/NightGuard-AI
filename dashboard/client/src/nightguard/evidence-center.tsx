'use client'

import { ExternalLink, FileCode2, FileText, Fingerprint, Image as ImageIcon, ScrollText, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { useEvidence } from '@/lib/nightguard/api'
import { agentById } from '@/lib/nightguard/agents'
import { formatDateTime, isSafeUrl, shortId, titleCase } from '@/lib/nightguard/format'
import { Panel, PanelHeader, PanelState, type Glow } from './primitives'

const KIND: Record<string, { icon: LucideIcon; glow: Glow }> = {
  report: { icon: FileText, glow: 'cyan' },
  diff: { icon: FileCode2, glow: 'violet' },
  log: { icon: ScrollText, glow: 'blue' },
  screenshot: { icon: ImageIcon, glow: 'success' },
}

export function EvidenceCenter() {
  const { data: evidence, error, isLoading } = useEvidence()
  const [kind, setKind] = useState('all')
  const kinds = ['all', ...Array.from(new Set((evidence ?? []).map((e) => e.kind.toLowerCase())))]
  const items = (evidence ?? []).filter((e) => kind === 'all' || e.kind.toLowerCase() === kind)

  return (
    <Panel glow="cyan" className="flex flex-col gap-5 p-5 md:p-6" aria-labelledby="evidence-title">
      <PanelHeader
        icon={Fingerprint}
        eyebrow="Evidence center"
        title={evidence ? `${evidence.length} artifacts` : undefined}
        id="evidence-title"
        action={
          kinds.length > 2 ? (
            <div role="group" aria-label="Filter evidence" className="flex flex-wrap gap-1 rounded-lg border border-border bg-secondary/50 p-1">
              {kinds.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  aria-pressed={kind === k}
                  className={cn(
                    'rounded-md px-3 py-1 text-xs font-medium capitalize',
                    kind === k ? 'bg-cyan/20 text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {k}
                </button>
              ))}
            </div>
          ) : undefined
        }
      />
      <PanelState error={error} isLoading={isLoading} isEmpty={items.length === 0} emptyLabel="No evidence collected yet" rows={4}>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => {
            const meta = KIND[item.kind.toLowerCase()] ?? { icon: FileText, glow: 'blue' as Glow }
            const Icon = meta.icon
            const safe = isSafeUrl(item.url)
            return (
              <li key={item.id}>
                <article className={cn('group flex h-full flex-col gap-3 rounded-xl border border-border bg-secondary/30 p-4 transition-all hover:border-[var(--glow)]/60 hover:bg-secondary/60', `ng-glow-${meta.glow}`)}>
                  <div className="flex items-start gap-3">
                    <div className="ng-icon-tile size-10 shrink-0">
                      <Icon className="size-5" aria-hidden="true" />
                    </div>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <h3 className="truncate font-medium text-foreground" title={item.title}>{item.title}</h3>
                      <p className="text-xs text-muted-foreground">
                        {titleCase(item.kind)}
                        {item.cycleNumber != null && ` · Cycle #${item.cycleNumber}`}
                        {item.agent && ` · ${agentById(item.agent)?.name ?? titleCase(item.agent)}`}
                      </p>
                    </div>
                  </div>
                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs">
                    <span className="text-muted-foreground">{formatDateTime(item.createdAt)}</span>
                    {safe ? (
                      <a
                        href={item.url!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 font-medium text-cyan hover:text-foreground"
                      >
                        Open <ExternalLink className="size-3" aria-hidden="true" />
                        <span className="sr-only">{item.title} (opens in new tab)</span>
                      </a>
                    ) : (
                      item.sha256 && <span className="font-mono text-muted-foreground" title={item.sha256}>sha256 {shortId(item.sha256, 8)}</span>
                    )}
                  </div>
                </article>
              </li>
            )
          })}
        </ul>
      </PanelState>
    </Panel>
  )
}
