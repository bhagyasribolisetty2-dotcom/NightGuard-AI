
'use client'

import useSWR, { useSWRConfig } from 'swr'
import type {
  AgentId,
  AgentState,
  AgentStep,
  Cycle,
  DashboardConfig,
  EvidenceItem,
  GitHubRepository,
  QualityMetrics,
  Repair,
  SystemStatus,
  SonarSummary,
} from './types'

const ENDPOINTS = {
  status: '/api/status',
  config: '/api/config',
  cycles: '/api/cycles',
  runs: '/api/runs',
  reports: '/api/reports',
  evidence: '/api/evidence',
  githubRepositories: '/api/github/repositories',
  githubStatus: '/api/github/status',
  githubDisconnect: '/api/github/disconnect',
  morningReport: '/api/morning-report',
  githubVerify: '/api/github/verify',
  sonarSummary: '/api/sonar/summary',
} as const

type RecordData = Record<string, any>

export interface ApiError extends Error {
  status?: number
}

export interface MorningReport {
  agent: string
  version: string
  generatedAt: string
  status: string
  overview: {
    detectedIssues: number
    plannedTasks: number
    repairsGenerated: number
    locallyVerified: number
    mergedRepairs: number
  }
  scout: {
    originalQualityGate: string
  }
  repair: {
    taskId: string
    branch: string
    file: string
    summary: string
    sessionId: string
    durationSeconds: number
    diffSha256: string
  }
  verification: {
    localStatus: string
    checks: { name: string; passed: boolean }[]
    sonarStatus: string
  }
  safety: {
    deniedToolCalls: number
    toolCalls: number
    humanApproval: string
    mergeAllowed: boolean
  }
  cost: {
    estimatedTirionUsd: number
  }
  nextAction: string
}

export interface GitHubConnection {
  connected: boolean
  account: string | null
  connectedAt: string | null
}

interface RunStepData extends RecordData {
  nodeId?: string
  status?: string
  startedAt?: string | null
  endedAt?: string | null
  inputSummary?: string | null
  outputSummary?: string | null
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' })

  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || `API request failed: ${url} (${response.status})`)
  }

  return response.json() as Promise<T>
}

function list(value: unknown): RecordData[] {
  if (Array.isArray(value)) return value as RecordData[]
  return []
}

function dateValue(value?: string | null): number {
  if (!value) return 0
  const parsed = new Date(value).getTime()
  return Number.isNaN(parsed) ? 0 : parsed
}

function newest<T extends RecordData>(items: T[], field: string): T | undefined {
  return [...items].sort(
    (a, b) => dateValue(b[field]) - dateValue(a[field]),
  )[0]
}

function normalizeAgent(value: string): AgentId | null {
  const id = value.toLowerCase().replace(/_/g, '-')

  const known: AgentId[] = [
    'scout',
    'surgeon',
    'guardian',
    'publisher',
    'remote-guardian',
    'reporter',
    'supervisor',
  ]

  return known.includes(id as AgentId) ? (id as AgentId) : null
}

function getSessionRunIds(cycles: RecordData[]): Set<string> {
  return new Set(cycles.map((cycle) => cycle.runId).filter(Boolean))
}

function mapAgentStep(step: RecordData): AgentStep | null {
  const agent = normalizeAgent(String(step.nodeId ?? ''))
  if (!agent) return null

  return {
    agent,
    status: String(step.status ?? 'unknown'),
    startedAt: step.startedAt ?? null,
    endedAt: step.endedAt ?? null,
    summary: step.outputSummary ?? step.inputSummary ?? null,
  }
}

function mapCycles(
  rawCycles: RecordData[],
  rawRuns: RecordData[],
  reports: RecordData[],
): Cycle[] {
  const runsById = new Map(rawRuns.map((run) => [run.runId, run]))

  const reportsById = new Map(
    reports.map((report) => [
      String(report.cycleRunId ?? ''),
      report,
    ]),
  )

  return rawCycles
    .map((raw) => {
      const run = runsById.get(raw.runId)
      const report = reportsById.get(String(raw.runId ?? ''))
      const overview = report?.output?.overview

      const steps = list(run?.steps)
        .map(mapAgentStep)
        .filter((step): step is AgentStep => step !== null)

      return {
        id: String(raw.runId ?? raw.cycle),
        cycleNumber: Number(raw.cycle),
        status: String(raw.status ?? 'unknown'),
        startedAt: String(raw.startedAt ?? ''),
        endedAt: raw.endedAt ?? null,
        disposition: raw.disposition ?? null,
        runId: raw.runId ?? null,
        issuesDetected:
          typeof overview?.detectedIssues === 'number'
            ? overview.detectedIssues
            : null,
        repairsExecuted:
          typeof overview?.repairsGenerated === 'number'
            ? overview.repairsGenerated
            : null,
        steps,
      }
    })
    .sort((a, b) => b.cycleNumber - a.cycleNumber)
}

function mapAgents(
  cycles: RecordData[],
  runs: RecordData[],
): AgentState[] {
  const sessionRunIds = getSessionRunIds(cycles)
  const sessionRuns = runs.filter((run) => sessionRunIds.has(run.runId))

  const agentIds: AgentId[] = [
    'scout',
    'surgeon',
    'guardian',
    'publisher',
    'remote-guardian',
    'reporter',
    'supervisor',
  ]

  return agentIds.map((id) => {
    const agentSteps = sessionRuns
      .flatMap((run): (RunStepData & { runStatus: string })[] =>
        list(run.steps).map((step): RunStepData & { runStatus: string } => ({
          ...step,
          runStatus: String(run.status ?? 'unknown'),
        })),
      )
      .filter((step) => normalizeAgent(String(step.nodeId ?? '')) === id)
      .sort((a, b) => dateValue(b.startedAt) - dateValue(a.startedAt))

    const latest = agentSteps[0]

    return {
      id,
      status: latest
        ? String(latest.status ?? latest.runStatus ?? 'unknown')
        : 'not_observed',
      lastActivity: latest?.outputSummary ?? latest?.inputSummary ?? null,
      lastRunAt: latest?.startedAt ?? null,
      tasksCompleted: agentSteps.filter(
        (step) => step.status === 'succeeded',
      ).length,
    }
  })
}

function latestReport(reports: RecordData[]): RecordData | undefined {
  return [...reports].sort(
    (a, b) =>
      dateValue(b.output?.generatedAt ?? b.startedAt) -
      dateValue(a.output?.generatedAt ?? a.startedAt),
  )[0]
}

function conditionValue(report: RecordData | undefined, metric: string) {
  const conditions = list(report?.output?.scout?.conditions)
  const condition = conditions.find((item) => item.metricKey === metric)
  if (condition?.actualValue == null) return undefined

  const value = Number(condition.actualValue)
  return Number.isFinite(value) ? value : undefined
}

function mapQuality(reports: RecordData[]): QualityMetrics {
  const report = latestReport(reports)
  const output = report?.output ?? {}
  const scout = output.scout ?? {}
  const verification = output.verification ?? {}
  const safety = output.safety ?? {}

  const repairReports = [...reports]
    .filter((item) => item.output?.repair?.taskId)
    .sort(
      (a, b) =>
        dateValue(b.output?.generatedAt ?? b.startedAt) -
        dateValue(a.output?.generatedAt ?? a.startedAt),
    )

  const repairsById = new Map<string, Repair>()

  for (const item of repairReports) {
    const repair = item.output.repair
    const taskId = String(repair.taskId)

    if (repairsById.has(taskId)) continue

    const itemVerification = item.output?.verification ?? {}
    const itemSafety = item.output?.safety ?? {}

    repairsById.set(taskId, {
      id: taskId,
      file: String(repair.file ?? 'Unknown file'),
      rule: null,
      severity: null,
      agent: 'Surgeon',
      status:
        itemSafety.mergeAllowed === true
          ? 'merged'
          : itemVerification.sonarStatus === 'passed' &&
              itemSafety.humanApproval === 'approved'
            ? 'approved'
            : itemVerification.localStatus === 'local_verification_passed'
              ? 'locally verified; approval pending'
              : 'generated; verification pending',
    })
  }

  const repairs = [...repairsById.values()]
  const repairTasks = list(scout.repairTasks)

  return {
    qualityGate:
      scout.originalQualityGate ??
      verification.sonarStatus ??
      'Unknown',

    coverage: conditionValue(report, 'new_coverage'),
    duplications: conditionValue(report, 'new_duplicated_lines_density'),

    bugs: null,
    vulnerabilities: null,
    codeSmells: null,
    securityHotspots: null,
    technicalDebtMinutes: null,

    analysisAvailable:
      typeof scout.analysisAvailable === 'boolean'
        ? scout.analysisAvailable
        : null,

    failedConditionsCount: Array.isArray(scout.failedConditions)
      ? scout.failedConditions.length
      : null,

    repairStatus:
      repairs.length > 0
        ? `${repairs.length} historical repair record(s) found`
        : repairTasks.length > 0
          ? `${repairTasks.length} repair task(s) identified`
          : 'No repair evidence available',

    localVerification: verification.localStatus ?? 'Unknown',

    toolCalls:
      typeof safety.toolCalls === 'number' ? safety.toolCalls : null,

    deniedToolCalls:
      typeof safety.deniedToolCalls === 'number'
        ? safety.deniedToolCalls
        : null,

    mergeAllowed:
      typeof safety.mergeAllowed === 'boolean'
        ? safety.mergeAllowed
        : null,

    estimatedTirionUsd:
      typeof output.cost?.estimatedTirionUsd === 'number'
        ? output.cost.estimatedTirionUsd
        : null,

    repairs,
  }
}

function mapEvidence(records: RecordData[]): EvidenceItem[] {
  return [...records]
    .map((record) => ({
      id: String(record.id ?? ''),
      title: String(record.title ?? 'Evidence record'),
      kind: String(record.kind ?? 'report'),
      createdAt: String(record.createdAt ?? ''),
      agent: record.agent ? String(record.agent) : null,
      sha256: record.sha256 ? String(record.sha256) : null,
      url: null,
    }))
    .filter((item) => item.id.length > 0)
    .sort((a, b) => dateValue(b.createdAt) - dateValue(a.createdAt))
}

const REFRESH = {
  refreshInterval: 30_000,
  revalidateOnFocus: true,
  shouldRetryOnError: false,
}

export function useSystemStatus() {
  return useSWR<SystemStatus>(
    ENDPOINTS.status,
    async () => {
      const [status, runs, reports] = await Promise.all([
        fetchJson<RecordData>(ENDPOINTS.status),
        fetchJson<RecordData[]>(ENDPOINTS.runs),
        fetchJson<RecordData[]>(ENDPOINTS.reports),
      ])

      const latest = newest(list(reports), 'startedAt')
      const qualityGate =
        latest?.output?.scout?.originalQualityGate ??
        latest?.output?.verification?.sonarStatus ??
        'Unknown'

      return {
        scheduler: {
          status: status.schedulerRunning ? 'Running' : 'Stopped',
          healthy: true,
        },
        sonarqube: {
          status: String(status.sonarQubeStatus ?? 'Unknown'),
          healthy: String(status.sonarQubeStatus).toUpperCase() === 'OK',
        },
        omegaRuns: list(runs).length,
        reports: list(reports).length,
        branch: status.branch ?? null,
        sessionId: status.latestSession ?? null,
        qualityGate,
      }
    },
    REFRESH,
  )
}

export function useCycles() {
  return useSWR<Cycle[]>(
    ENDPOINTS.cycles,
    async () => {
      const [cycles, runs, reports] = await Promise.all([
        fetchJson<RecordData[]>(ENDPOINTS.cycles),
        fetchJson<RecordData[]>(ENDPOINTS.runs),
        fetchJson<RecordData[]>(ENDPOINTS.reports),
      ])

      return mapCycles(list(cycles), list(runs), list(reports))
    },
    REFRESH,
  )
}

export function useAgents() {
  return useSWR<AgentState[]>(
    'nightguard-agents',
    async () => {
      const [cycles, runs] = await Promise.all([
        fetchJson<RecordData[]>(ENDPOINTS.cycles),
        fetchJson<RecordData[]>(ENDPOINTS.runs),
      ])

      return mapAgents(list(cycles), list(runs))
    },
    REFRESH,
  )
}

export function useQuality() {
  return useSWR<QualityMetrics>(
    'nightguard-quality',
    async () => {
      const reports = await fetchJson<RecordData[]>(ENDPOINTS.reports)
      return mapQuality(list(reports))
    },
    REFRESH,
  )
}

export function useEvidence() {
  return useSWR<EvidenceItem[]>(
    'nightguard-evidence',
    async () => {
      const records = await fetchJson<RecordData[]>(ENDPOINTS.evidence)
      return mapEvidence(list(records))
    },
    REFRESH,
  )
}

export function useMorningReport() {
  return useSWR<MorningReport>(
    ENDPOINTS.morningReport,
    async () => fetchJson<MorningReport>(ENDPOINTS.morningReport),
    REFRESH,
  )
}

export function useSonarSummary() {
  return useSWR<SonarSummary>(
    ENDPOINTS.sonarSummary,
    fetchJson,
    {
      refreshInterval: 60_000,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )
}

export function useRefreshAll() {
  const { mutate } = useSWRConfig()

  return () =>
    mutate(
      (key) =>
        typeof key === 'string' &&
        (key.startsWith('/api/') || key.startsWith('nightguard-')),
    )
}

export function useGitHubRepositories() {
  return useSWR<GitHubRepository[]>(
    ENDPOINTS.githubRepositories,
    fetchJson,
    {
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )
}

export function useDashboardConfig() {
  return useSWR<DashboardConfig | null>(
    ENDPOINTS.config,
    fetchJson,
    {
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )
}

export function useGitHubStatus() {
  return useSWR<GitHubConnection>(
    ENDPOINTS.githubStatus,
    fetchJson,
    {
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )
}

export async function disconnectGitHub(): Promise<void> {
  const response = await fetch(ENDPOINTS.githubDisconnect, {
    method: 'POST',
  })

  if (!response.ok) {
    throw new Error('Could not disconnect GitHub.')
  }
}

export interface GitHubAccessVerification {
  accessible: boolean
  path?: string
  type?: string
  error?: string
}

export async function verifyGitHubAccess(): Promise<GitHubAccessVerification> {
  const response = await fetch(ENDPOINTS.githubVerify, {
    method: 'GET',
    cache: 'no-store',
  })

  const result = await response.json() as GitHubAccessVerification

  if (!response.ok) {
    throw new Error(result.error || 'GitHub access verification failed.')
  }

  return result
}

export async function saveDashboardConfig(
  config: Pick<
    DashboardConfig,
    | 'repository'
    | 'branch'
    | 'projectFolder'
    | 'analysisEnabled'
    | 'repairEnabled'
  >,
): Promise<DashboardConfig> {
  const response = await fetch(ENDPOINTS.config, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(config),
  })

  const result = await response.json()

  if (!response.ok) {
    throw new Error(result.error ?? 'Could not save configuration.')
  }

  return result.config as DashboardConfig
}
