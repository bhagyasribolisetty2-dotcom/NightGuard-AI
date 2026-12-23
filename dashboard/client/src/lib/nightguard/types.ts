
export type AgentId =
  | 'scout'
  | 'surgeon'
  | 'guardian'
  | 'publisher'
  | 'remote-guardian'
  | 'reporter'
  | 'supervisor'

export type CycleStatus =
  | 'succeeded'
  | 'failed'
  | 'running'
  | 'queued'
  | (string & {})

export interface AgentStep {
  agent: AgentId | (string & {})
  status: string
  startedAt?: string | null
  endedAt?: string | null
  summary?: string | null
}

export interface Cycle {
  id: string
  cycleNumber: number
  status: CycleStatus
  startedAt: string
  endedAt?: string | null
  disposition?: string | null
  runId?: string | null
  issuesDetected?: number | null
  repairsExecuted?: number | null
  steps?: AgentStep[] | null
}

export interface ServiceHealth {
  status: string
  healthy?: boolean
}

export interface SystemStatus {
  scheduler: ServiceHealth
  sonarqube: ServiceHealth
  omegaRuns: number
  reports: number
  branch?: string | null
  sessionId?: string | null
  qualityGate?: string | null
}

export interface AgentState {
  id: AgentId | (string & {})
  status: string
  lastActivity?: string | null
  lastRunAt?: string | null
  tasksCompleted?: number | null
}

export interface Repair {
  id: string
  file: string
  rule?: string | null
  severity?: string | null
  status: string
  cycleNumber?: number | null
  agent?: string | null
}

export interface QualityMetrics {
  qualityGate: string
  bugs?: number | null
  vulnerabilities?: number | null
  codeSmells?: number | null
  coverage?: number | null
  duplications?: number | null
  securityHotspots?: number | null
  technicalDebtMinutes?: number | null
  repairs?: Repair[] | null
  analysisAvailable?: boolean | null
  failedConditionsCount?: number | null
  repairStatus?: string | null
  localVerification?: string | null
  toolCalls?: number | null
  deniedToolCalls?: number | null
  mergeAllowed?: boolean | null
  estimatedTirionUsd?: number | null
}

export interface EvidenceItem {
  id: string
  title: string
  kind: string
  cycleNumber?: number | null
  createdAt: string
  url?: string | null
  sha256?: string | null
  agent?: string | null
}

export interface GitHubRepository {
  nameWithOwner: string
  description: string
  isPrivate: boolean
  defaultBranch: string | null
  viewerPermission: string
}

export type SectionId =
  | 'command'
  | 'agents'
  | 'timeline'
  | 'quality'
  | 'evidence'
  | 'repositories'

export interface DashboardConfig {
  repository: string
  branch: string
  projectFolder: string
  analysisEnabled: boolean
  repairEnabled: boolean
  publishingEnabled: false
  confirmedForAnalysis: boolean
  updatedAt: string
}

export interface SonarIssue {
  key: string
  rule: string
  severity: string
  type: string
  message: string
  component: string
  line: number | null
  status: string
}

export interface SonarQualityGateCondition {
  status?: string
  metricKey?: string
  comparator?: string
  errorThreshold?: string
  actualValue?: string
}

export interface SonarSummary {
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
    projectTotalIssues: number
    severityCounts: Record<string, number>
    typeCounts: Record<string, number>
    issues: SonarIssue[]
  }
  qualityGate: {
    status: string
    conditions: SonarQualityGateCondition[]
    ignoredConditions: boolean
    scope: string
  }
}
