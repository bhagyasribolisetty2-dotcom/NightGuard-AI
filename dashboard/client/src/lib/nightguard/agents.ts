import {
  BrainCircuit,
  Eye,
  FileText,
  GitPullRequestArrow,
  RadioTower,
  ShieldCheck,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { AgentId } from './types'

export interface AgentDefinition {
  id: AgentId
  name: string
  role: string
  description: string
  icon: LucideIcon
  glow: 'cyan' | 'violet' | 'blue' | 'success' | 'warning'
  publishing?: boolean
}

export const AGENT_ROSTER: AgentDefinition[] = [
  {
    id: 'scout',
    name: 'Scout',
    role: 'Detection',
    description: 'Scans the codebase and SonarQube findings to surface new technical debt.',
    icon: Eye,
    glow: 'cyan',
  },
  {
    id: 'surgeon',
    name: 'Surgeon',
    role: 'Targeted repair',
    description: 'Plans and applies minimal, scoped patches for prioritised issues.',
    icon: Zap,
    glow: 'violet',
  },
  {
    id: 'guardian',
    name: 'Guardian',
    role: 'Local verification',
    description: 'Runs tests and quality gates locally before any change is accepted.',
    icon: ShieldCheck,
    glow: 'success',
  },
  {
    id: 'publisher',
    name: 'Publisher',
    role: 'Release',
    description: 'Prepares branches and pull requests. Publishing is disabled in read-only mode.',
    icon: GitPullRequestArrow,
    glow: 'warning',
    publishing: true,
  },
  {
    id: 'remote-guardian',
    name: 'Remote Guardian',
    role: 'Remote verification',
    description: 'Confirms CI and remote quality analysis on the pushed branch.',
    icon: RadioTower,
    glow: 'blue',
  },
  {
    id: 'reporter',
    name: 'Reporter',
    role: 'Evidence',
    description: 'Compiles cycle reports, diffs and logs into the evidence center.',
    icon: FileText,
    glow: 'cyan',
  },
  {
    id: 'supervisor',
    name: 'Supervisor',
    role: 'Orchestration',
    description: 'Coordinates the crew, enforces safety policy and decides cycle disposition.',
    icon: BrainCircuit,
    glow: 'violet',
  },
]

export function agentById(id?: string | null) {
  if (!id) return undefined
  const key = id.toLowerCase().replace(/[\s_]+/g, '-')
  return AGENT_ROSTER.find((a) => a.id === key)
}
