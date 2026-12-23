
'use client'

import { useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  FileText,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { useMorningReport } from '@/lib/nightguard/api'

function readable(value: string) {
  return value.replace(/[_-]+/g, ' ')
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString()
}

function Metric({
  label,
  value,
}: {
  label: string
  value: number
}) {
  return (
    <div className="rounded-xl border border-border bg-secondary/40 p-4">
      <p className="text-2xl font-bold tabular-nums text-foreground">
        {value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

export function MorningReport() {
  const { data: report, error, isLoading } = useMorningReport()
  const [expanded, setExpanded] = useState(true)

  if (isLoading) {
    return (
      <section className="rounded-2xl border border-border bg-card p-5">
        <p className="text-sm text-muted-foreground">
          Loading Morning Report...
        </p>
      </section>
    )
  }

  if (error || !report) {
    return (
      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="flex items-center gap-2">
          <FileText className="size-5 text-violet" />
          <h2 className="font-semibold text-foreground">Morning Report</h2>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Morning Report is unavailable. Check that the report file exists
          in the server reports directory.
        </p>
      </section>
    )
  }

  const localPassed =
    report.verification.localStatus === 'local_verification_passed'

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-violet/10">
            <FileText className="size-5 text-violet" />
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Reporter · {report.agent} v{report.version}
            </p>
            <h2 className="text-lg font-semibold text-foreground">
              Morning Report
            </h2>
            <p className="text-xs text-muted-foreground">
              Generated {formatDate(report.generatedAt)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border border-warning/30 bg-warning/10 px-3 py-1 text-xs font-medium capitalize text-warning">
            {readable(report.status)}
          </span>
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="rounded-lg border border-border p-2 text-muted-foreground hover:bg-secondary"
            aria-label={expanded ? 'Collapse report' : 'Expand report'}
          >
            {expanded
              ? <ChevronUp className="size-4" />
              : <ChevronDown className="size-4" />}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-5">
        <Metric label="Issues detected" value={report.overview.detectedIssues} />
        <Metric label="Tasks planned" value={report.overview.plannedTasks} />
        <Metric label="Repairs generated" value={report.overview.repairsGenerated} />
        <Metric label="Locally verified" value={report.overview.locallyVerified} />
        <Metric label="Merged repairs" value={report.overview.mergedRepairs} />
      </div>

      <div className="grid gap-3 px-5 pb-5 sm:grid-cols-3">
        <div className="flex items-center gap-3 rounded-xl border border-border p-3">
          {localPassed
            ? <CheckCircle2 className="size-5 text-success" />
            : <XCircle className="size-5 text-danger" />}
          <div>
            <p className="text-xs text-muted-foreground">Local verification</p>
            <p className="text-sm font-medium text-foreground">
              {readable(report.verification.localStatus)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border p-3">
          <Clock3 className="size-5 text-warning" />
          <div>
            <p className="text-xs text-muted-foreground">SonarQube verification</p>
            <p className="text-sm font-medium capitalize text-foreground">
              {readable(report.verification.sonarStatus)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border p-3">
          <ShieldAlert className="size-5 text-warning" />
          <div>
            <p className="text-xs text-muted-foreground">Human approval</p>
            <p className="text-sm font-medium capitalize text-foreground">
              {readable(report.safety.humanApproval)}
            </p>
          </div>
        </div>
      </div>

      {expanded && (
        <div className="flex flex-col gap-5 border-t border-border p-5">
          <div>
            <h3 className="mb-3 flex items-center gap-2 font-semibold text-foreground">
              <ShieldCheck className="size-4 text-violet" />
              Verification checks
            </h3>
            <div className="grid gap-2 sm:grid-cols-3">
              {report.verification.checks.map((check) => (
                <div
                  key={check.name}
                  className="flex items-center gap-2 rounded-lg bg-secondary/40 p-3 text-sm"
                >
                  {check.passed
                    ? <CheckCircle2 className="size-4 shrink-0 text-success" />
                    : <XCircle className="size-4 shrink-0 text-danger" />}
                  <span className="text-foreground">{check.name}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-2 font-semibold text-foreground">
              Repair details
            </h3>
            <div className="rounded-xl border border-border p-4">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">Affected file</dt>
                  <dd className="mt-1 break-all font-medium text-foreground">
                    {report.repair.file}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Branch</dt>
                  <dd className="mt-1 break-all font-medium text-foreground">
                    {report.repair.branch}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Task ID</dt>
                  <dd className="mt-1 break-all font-mono text-xs text-foreground">
                    {report.repair.taskId}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Repair duration</dt>
                  <dd className="mt-1 font-medium text-foreground">
                    {report.repair.durationSeconds.toFixed(2)} seconds
                  </dd>
                </div>
              </dl>
              <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                {report.repair.summary}
              </p>
              <p className="mt-3 break-all font-mono text-xs text-muted-foreground">
                Diff SHA-256: {report.repair.diffSha256}
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border p-4">
              <h3 className="font-semibold text-foreground">Safety</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                Tool calls: {report.safety.toolCalls}
              </p>
              <p className="text-sm text-muted-foreground">
                Denied tool calls: {report.safety.deniedToolCalls}
              </p>
              <p className="mt-2 text-sm font-medium text-warning">
                Merge allowed: {report.safety.mergeAllowed ? 'Yes' : 'No'}
              </p>
            </div>

            <div className="rounded-xl border border-border p-4">
              <h3 className="font-semibold text-foreground">Execution cost</h3>
              <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
                ${report.cost.estimatedTirionUsd.toFixed(6)}
              </p>
              <p className="text-xs text-muted-foreground">
                Estimated Tirion cost
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-warning/30 bg-warning/5 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-warning">
              Next action
            </p>
            <p className="mt-2 text-sm text-foreground">
              {report.nextAction}
            </p>
          </div>
        </div>
      )}
    </section>
  )
}
