
'use client'

import { useMemo, useState } from 'react'
import { useCycles } from '@/lib/nightguard/api'
import { computeCycleStats } from '@/lib/nightguard/format'
import type { SectionId } from '@/lib/nightguard/types'
import { AgentWorkspace } from './agent-workspace'
import { RecentCycles } from './cycles-table'
import { EvidenceCenter } from './evidence-center'
import { ExecutionTimeline } from './execution-timeline'
import { Hero, SystemStatusPanel } from './hero'
import { KpiCards } from './kpi-cards'
import { ExecutionHealth, NightCrew, QuickOverview } from './overview-panels'
import { QualityRepair } from './quality-repair'
import { RepositorySettings } from './repository-settings'
import { MobileNav, SECTIONS, Sidebar } from './sidebar'
import { TopBar } from './top-bar'
import { MorningReport } from './morning-report'
import { SonarInsights } from './sonar-insights'

export function Dashboard() {
  const [section, setSection] = useState<SectionId>('command')
  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0]

  function select(id: SectionId) {
    setSection(id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="flex min-h-dvh">
      <Sidebar active={section} onSelect={select} />

      <main className="flex min-w-0 flex-1 flex-col gap-5 px-4 py-5 md:px-6 lg:px-8 lg:py-7">
        <MobileNav active={section} onSelect={select} />

        <TopBar
          title={current.title}
          subtitle={current.subtitle}
          icon={current.icon}
        />

        <div key={section} className="ng-rise flex flex-col gap-5">
          {section === 'command' && <CommandCenter onNavigate={select} />}
          {section === 'agents' && <AgentWorkspace />}
          {section === 'timeline' && <ExecutionTimeline />}
          {section === 'quality' && <QualityRepair />}
          {section === 'evidence' && <EvidenceCenter />}
          {section === 'repositories' && <RepositorySettings />}
        </div>
      </main>
    </div>
  )
}

function CommandCenter({
  onNavigate,
}: {
  onNavigate: (id: SectionId) => void
}) {
  const { data: cycles, error, isLoading } = useCycles()

  const stats = useMemo(
    () => (cycles ? computeCycleStats(cycles) : null),
    [cycles],
  )

  return (
    <>
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <Hero />
        </div>

        <div className="xl:col-span-4">
          <SystemStatusPanel />
        </div>
      </div>

      <KpiCards
        stats={stats}
        isLoading={isLoading}
        hasError={Boolean(error)}
      />

      <MorningReport />

      <SonarInsights />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-12">
        <div className="xl:col-span-4">
          <ExecutionHealth
            stats={stats}
            error={error}
            isLoading={isLoading}
          />
        </div>

        <div className="xl:col-span-3">
          <QuickOverview stats={stats} />
        </div>

        <div className="md:col-span-2 xl:col-span-5">
          <NightCrew onOpen={() => onNavigate('agents')} />
        </div>
      </div>

      <RecentCycles
        cycles={cycles}
        error={error}
        isLoading={isLoading}
        onViewAll={() => onNavigate('timeline')}
      />
    </>
  )
}
