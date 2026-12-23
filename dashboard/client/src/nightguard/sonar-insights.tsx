
'use client'

import { useState } from 'react'
import useSWR from 'swr'
import {
  AlertCircle,
  Bug,
  CheckCircle2,
  Clock,
  Code2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'

interface SonarIssue {
  key: string | null
  rule: string | null
  severity: string
  type: string
  message: string
  component: string | null
  line: number | null
  status: string | null
}

interface SonarSummary {
  connected: boolean
  source: string
  organization: string
  projectKey: string
  repository: string
  branch: string
  projectFolder: string
  retrievedAt: string
  analysis: {
    existingResultsOnly: boolean
    totalIssues: number
    returnedIssues: number
    projectTotalIssues?: number
    severityCounts: Record<string, number>
    typeCounts: Record<string, number>
    issues: SonarIssue[]
  }
  qualityGate: {
    status: string
    conditions: Array<{
      status?: string
      metricKey?: string
      comparator?: string
      errorThreshold?: string
      actualValue?: string
    }>
    ignoredConditions: boolean
  }
}

async function fetchSonarSummary(url: string): Promise<SonarSummary> {
  const response = await fetch(url, { cache: 'no-store' })
  const result = await response.json()

  if (!response.ok) {
    throw new Error(result.error || 'Could not retrieve SonarQube results.')
  }

  return result as SonarSummary
}

const REFRESH = {
  refreshInterval: 30_000,
  revalidateOnFocus: true,
  shouldRetryOnError: false,
}

function MetricCard({
  label,
  value,
  icon: Icon,
  description,
}: {
  label: string
  value: number
  icon: typeof Bug
  description: string
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-center justify-between">
        <span className="text-sm text-slate-400">{label}</span>
        <Icon className="h-4 w-4 text-slate-400" />
      </div>
      <div className="mt-3 text-3xl font-semibold text-white">
        {value}
      </div>
      <p className="mt-1 text-xs text-slate-500">{description}</p>
    </div>
  )
}

function severityClass(severity: string) {
  switch (severity.toUpperCase()) {
    case 'BLOCKER':
    case 'CRITICAL':
      return 'bg-red-500/15 text-red-300'
    case 'MAJOR':
      return 'bg-orange-500/15 text-orange-300'
    case 'MINOR':
      return 'bg-yellow-500/15 text-yellow-300'
    case 'INFO':
      return 'bg-blue-500/15 text-blue-300'
    default:
      return 'bg-slate-500/15 text-slate-300'
  }
}

function qualityGateLabel(status: string) {
  switch (status.toUpperCase()) {
    case 'OK':
      return 'Passed'
    case 'ERROR':
      return 'Failed'
    case 'NONE':
      return 'Not configured / unavailable'
    default:
      return 'Unknown'
  }
}

export function SonarInsights() {
  const { data, error, isLoading, mutate } = useSWR<SonarSummary>(
    '/api/sonar/summary',
    fetchSonarSummary,
    REFRESH,
  )

  const [showAll, setShowAll] = useState(false)

  const issues = data?.analysis.issues ?? []
  const visibleIssues = showAll ? issues : issues.slice(0, 8)

  const lastUpdated = data?.retrievedAt
    ? new Date(data.retrievedAt).toLocaleString()
    : null

  return (
    <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#111827]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-5">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-cyan-400" />
            <h2 className="text-lg font-semibold text-white">
              SonarQube Insights
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Live findings for your verified repository folder
          </p>
        </div>

        <button
          type="button"
          onClick={() => mutate()}
          disabled={isLoading}
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300 transition hover:bg-white/10 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="space-y-5 p-5">
        {isLoading && !data && (
          <div className="flex items-center gap-2 py-8 text-sm text-slate-400">
            <RefreshCw className="h-4 w-4 animate-spin" />
            Loading SonarQube results...
          </div>
        )}

        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/10 p-4">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            <div>
              <p className="font-medium text-red-300">
                Could not load SonarQube results
              </p>
              <p className="mt-1 text-sm text-slate-400">
                {error.message}
              </p>
            </div>
          </div>
        )}

        {data && (
          <>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
              <span>Repository: {data.repository}</span>
              <span>Branch: {data.branch}</span>
              <span>Folder: {data.projectFolder}</span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                label="Total Issues"
                value={data.analysis.totalIssues}
                icon={AlertCircle}
                description="In selected folder"
              />
              <MetricCard
                label="Bugs"
                value={data.analysis.typeCounts.BUG ?? 0}
                icon={Bug}
                description="Potential functional problems"
              />
              <MetricCard
                label="Vulnerabilities"
                value={data.analysis.typeCounts.VULNERABILITY ?? 0}
                icon={ShieldAlert}
                description="Potential security risks"
              />
              <MetricCard
                label="Code Smells"
                value={data.analysis.typeCounts.CODE_SMELL ?? 0}
                icon={Code2}
                description="Maintainability findings"
              />
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-medium text-white">Quality Gate</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    SonarQube Cloud reported status
                  </p>
                </div>

                <span className="rounded-full bg-slate-500/15 px-3 py-1 text-sm text-slate-300">
                  {qualityGateLabel(data.qualityGate.status)}
                </span>
              </div>

              {data.qualityGate.conditions.length > 0 && (
                <div className="mt-4 space-y-2">
                  {data.qualityGate.conditions.map((condition, index) => (
                    <div
                      key={`${condition.metricKey ?? 'condition'}-${index}`}
                      className="flex flex-wrap justify-between gap-2 border-t border-white/5 pt-2 text-sm"
                    >
                      <span className="text-slate-400">
                        {condition.metricKey ?? 'Condition'}
                      </span>
                      <span className="text-slate-300">
                        {condition.status ?? 'Unknown'}
                        {condition.actualValue
                          ? ` · ${condition.actualValue}`
                          : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {data.qualityGate.status === 'NONE' && (
                <p className="mt-3 text-sm text-slate-400">
                  No quality-gate status was returned for this project and branch.
                  This is not a Passed or Failed result.
                </p>
              )}
            </div>

            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-medium text-white">Detected Findings</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {issues.length} findings in {data.projectFolder}
                  </p>
                </div>
                <span className="text-xs text-slate-500">
                  {data.analysis.projectTotalIssues ?? '—'} across entire SonarQube project
                </span>
              </div>

              {issues.length === 0 ? (
                <div className="rounded-xl border border-white/10 p-6 text-center">
                  <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-400" />
                  <p className="mt-2 text-sm text-slate-300">
                    No findings returned for this folder.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {visibleIssues.map((issue, index) => {
                    const filePath = issue.component?.split(':').slice(1).join(':') ?? ''

                    return (
                      <div
                        key={issue.key ?? `${filePath}-${issue.line}-${index}`}
                        className="rounded-xl border border-white/10 bg-white/[0.02] p-4"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${severityClass(issue.severity)}`}>
                            {issue.severity}
                          </span>
                          <span className="rounded-full bg-white/5 px-2 py-1 text-[10px] text-slate-400">
                            {issue.type.replace(/_/g, ' ')}
                          </span>
                          {issue.rule && (
                            <span className="text-xs text-slate-500">
                              {issue.rule}
                            </span>
                          )}
                        </div>

                        <p className="mt-3 text-sm leading-6 text-slate-200">
                          {issue.message}
                        </p>

                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="break-all">{filePath}</span>
                          {issue.line !== null && (
                            <span className="shrink-0 rounded bg-white/5 px-2 py-1">
                              Line {issue.line}
                            </span>
                          )}
                        </div>
                      </div>
                    )
                  })}

                  {issues.length > 8 && (
                    <button
                      type="button"
                      onClick={() => setShowAll((value) => !value)}
                      className="w-full rounded-lg border border-white/10 py-2 text-sm text-slate-300 hover:bg-white/5"
                    >
                      {showAll ? 'Show fewer findings' : `Show all ${issues.length} findings`}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-4 text-xs text-slate-500">
              <Clock className="h-3.5 w-3.5" />
              <span>Retrieved: {lastUpdated}</span>
              <span>·</span>
              <span>Existing analysis results only</span>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
