'use client'

import { Activity, Clock, Cpu, FileText, FolderGit2, Lock, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { SectionId } from '@/lib/nightguard/types'

export const SECTIONS: { id: SectionId; label: string; title: string; subtitle: string; icon: LucideIcon }[] = [
  { id: 'command', label: 'Command Center', title: 'Command Center', subtitle: 'Live operations overview and system health', icon: Activity },
  { id: 'agents', label: 'Agent Workspace', title: 'Agent Workspace', subtitle: 'State and recent activity of the night crew', icon: Cpu },
  { id: 'timeline', label: 'Execution Timeline', title: 'Execution Timeline', subtitle: 'Every nightshift cycle, step by step', icon: Clock },
  { id: 'quality', label: 'Quality & Repair', title: 'Quality & Repair', subtitle: 'Code quality metrics and executed repairs', icon: ShieldCheck },
  { id: 'evidence', label: 'Evidence Center', title: 'Evidence Center', subtitle: 'Reports, diffs and logs produced by each cycle', icon: FileText },
  { id: 'repositories', label: 'Repositories', title: 'Repositories', subtitle: 'Discover and select a GitHub repository', icon: FolderGit2 },
]

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className={cn('flex items-center gap-3', !compact && 'flex-col text-center')}>
      <div
        className={cn(
          'ng-glow-cyan ng-icon-tile relative',
          compact ? 'size-9' : 'size-16 rounded-2xl',
        )}
      >
        <ShieldCheck className={compact ? 'size-5' : 'size-8'} aria-hidden="true" />
        <Sparkles className={cn('absolute text-violet', compact ? 'right-0.5 top-0.5 size-2.5' : 'right-1.5 top-1.5 size-3.5')} aria-hidden="true" />
      </div>
      <div className="flex flex-col">
        <span className={cn('font-semibold tracking-wide text-foreground', compact ? 'text-sm' : 'text-lg')}>NIGHTGUARD AI</span>
        <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground">Tech Debt Night Crew</span>
      </div>
    </div>
  )
}

export function Sidebar({ active, onSelect }: { active: SectionId; onSelect: (id: SectionId) => void }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-8 border-r border-sidebar-border bg-sidebar/80 px-4 py-8 backdrop-blur lg:flex">
      <BrandMark />
      <nav aria-label="Dashboard sections" className="flex flex-col gap-2">
        <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Operations</p>
        <ul className="flex flex-col gap-1">
          {SECTIONS.map(({ id, label, icon: Icon }) => {
            const isActive = id === active
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => onSelect(id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-all',
                    isActive
                      ? 'border-violet/60 bg-gradient-to-r from-violet/30 to-blue/10 text-foreground shadow-[0_0_20px_-6px_var(--ng-violet)]'
                      : 'border-transparent text-sidebar-foreground hover:border-border hover:bg-sidebar-accent hover:text-foreground',
                  )}
                >
                  <Icon className={cn('size-4', isActive ? 'text-cyan' : 'text-muted-foreground')} aria-hidden="true" />
                  {label}
                </button>
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="mt-auto flex flex-col gap-6">
        <div className="ng-panel ng-glow-violet flex items-center gap-3 p-3">
          <Lock className="size-5 shrink-0 text-violet" aria-hidden="true" />
          <div className="flex flex-col">
            <span className="text-sm font-medium text-foreground">Read-only mode</span>
            <span className="text-xs text-muted-foreground">Publishing disabled</span>
          </div>
        </div>
        <div className="text-center">
          <p className="text-xs font-semibold tracking-widest text-sidebar-foreground">NIGHTGUARD AI</p>
          <p className="text-[11px] text-muted-foreground">Observe · Verify · Recover</p>
        </div>
      </div>
    </aside>
  )
}

export function MobileNav({ active, onSelect }: { active: SectionId; onSelect: (id: SectionId) => void }) {
  return (
    <div className="flex flex-col gap-4 lg:hidden">
      <div className="flex items-center justify-between">
        <BrandMark compact />
        <span className="inline-flex items-center gap-1.5 rounded-md border border-violet/40 bg-violet/10 px-2 py-1 text-xs text-violet">
          <Lock className="size-3" aria-hidden="true" />
          Read-only
        </span>
      </div>
      <nav aria-label="Dashboard sections" className="ng-scroll -mx-4 overflow-x-auto px-4">
        <ul className="flex gap-2">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => onSelect(id)}
                aria-current={id === active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2 whitespace-nowrap rounded-lg border px-3 py-2 text-sm',
                  id === active ? 'border-violet/60 bg-violet/20 text-foreground' : 'border-border bg-card/60 text-muted-foreground',
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                {label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
