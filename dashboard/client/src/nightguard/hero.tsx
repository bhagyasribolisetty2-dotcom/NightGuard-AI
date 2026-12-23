
'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  AlertCircle,
  Box,
  FileText,
  Moon,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Workflow,
} from 'lucide-react'
import { useSystemStatus } from '@/lib/nightguard/api'
import { formatNumber, titleCase, toneFor } from '@/lib/nightguard/format'
import { Panel, PanelState, StatusDot, StatusPill } from './primitives'

type SchedulerStatus = {
  running: boolean
  pid: number | null
  stopping: boolean
  logFile?: string
}

export function Hero() {
  const [scheduler, setScheduler] = useState<SchedulerStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [checking, setChecking] = useState(true)
  const [message, setMessage] = useState('')
  const [messageIsError, setMessageIsError] = useState(false)

  const refreshScheduler = useCallback(async () => {
    try {
      const response = await fetch('/api/scheduler/status', {
        method: 'GET',
        cache: 'no-store',
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || result.message || 'Unable to read scheduler status.')
      }

      setScheduler(result)
      setMessage('')
      setMessageIsError(false)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to connect to the scheduler.')
      setMessageIsError(true)
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    void refreshScheduler()

    const interval = window.setInterval(() => {
      void refreshScheduler()
    }, 3000)

    return () => window.clearInterval(interval)
  }, [refreshScheduler])

  const controlScheduler = async (action: 'start' | 'stop') => {
    setLoading(true)
    setMessage('')
    setMessageIsError(false)

    try {
      const response = await fetch(`/api/scheduler/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      })

      const result = await response.json().catch(() => ({}))

      if (!response.ok) {
        throw new Error(
          result.error ||
          result.message ||
          `Could not ${action} the scheduler.`
        )
      }

      setMessage(
        result.message ||
        (action === 'start'
          ? 'Scheduler start requested. Checking its status...'
          : 'Scheduler stop requested. Waiting for the current cycle to finish...')
      )

      await refreshScheduler()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `Failed to ${action} scheduler.`)
      setMessageIsError(true)
      await refreshScheduler()
    } finally {
      setLoading(false)
    }
  }

  const isRunning = scheduler?.running === true
  const isStopping = scheduler?.stopping === true

  return (
    <Panel glow="violet" className="relative min-h-56 overflow-hidden" aria-labelledby="hero-title">
      <img
        src="/images/nightguard-hero.png"
        alt=""
        className="absolute inset-0 h-full w-full object-cover object-right opacity-90"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-background via-background/85 to-transparent" aria-hidden="true" />

      <div className="relative flex h-full flex-col justify-center gap-4 p-6 md:p-8">
        <span className="inline-flex w-fit items-center gap-2 rounded-md border border-success/40 bg-success/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-success">
          <StatusDot tone="success" />
          Nightshift operations
        </span>

        <h2 id="hero-title" className="text-balance text-3xl font-bold tracking-tight text-foreground md:text-5xl">
          You sleep. <span className="ng-gradient-text">We debug.</span>
        </h2>

        <p className="max-w-md text-pretty leading-relaxed text-muted-foreground md:text-base">
          Autonomous technical-debt monitoring, targeted repair orchestration and quality verification.
        </p>

        <div className="flex flex-wrap gap-2">
          <Chip icon={Moon}>Overnight automation</Chip>
          <Chip icon={ShieldCheck}>Safety-first execution</Chip>
        </div>

        <div className="mt-2 flex flex-col gap-3 rounded-xl border border-border/70 bg-background/80 p-4 backdrop-blur-md md:max-w-xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Scheduler control
              </p>
              <div className="mt-1 flex items-center gap-2">
                <StatusDot
                  tone={
                    isStopping
                      ? 'warning'
                      : isRunning
                        ? 'success'
                        : scheduler
                          ? 'danger'
                          : 'warning'
                  }
                />
                <span className="text-sm font-semibold text-foreground">
                  {checking && !scheduler
                    ? 'Checking status...'
                    : isStopping
                      ? 'Stopping after current cycle'
                      : isRunning
                        ? 'Analysis running'
                        : scheduler
                          ? 'Analysis stopped'
                          : 'Status unavailable'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void refreshScheduler()}
              disabled={checking || loading}
              className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${checking ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {scheduler?.pid && (
            <p className="text-xs text-muted-foreground">
              Scheduler process ID: {scheduler.pid}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void controlScheduler('start')}
              disabled={loading || checking || isRunning || isStopping}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-success px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="size-4" />
              {loading && !isRunning ? 'Please wait...' : 'Start Analyzing'}
            </button>

            <button
              type="button"
              onClick={() => void controlScheduler('stop')}
              disabled={loading || checking || !isRunning || isStopping}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-danger/50 bg-danger/10 px-4 py-2.5 text-sm font-semibold text-danger transition hover:bg-danger/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Square className="size-4" />
              {isStopping ? 'Stopping...' : 'Stop Analyzing'}
            </button>
          </div>

          {message && (
            <p
              role="status"
              className={`flex items-start gap-2 text-xs ${
                messageIsError ? 'text-danger' : 'text-muted-foreground'
              }`}
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              {message}
            </p>
          )}

          <p className="text-[11px] text-muted-foreground">
            Start requires a saved, confirmed dashboard configuration and valid Sonar credentials.
            Stop requests a graceful shutdown after the current cycle.
          </p>
        </div>
      </div>
    </Panel>
  )
}

function Chip({ icon: Icon, children }: { icon: typeof Moon; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-lg border border-border bg-secondary/70 px-3 py-1.5 text-xs text-foreground backdrop-blur">
      <Icon className="size-3.5 text-violet" aria-hidden="true" />
      {children}
    </span>
  )
}

export function SystemStatusPanel() {
  const { data, error, isLoading } = useSystemStatus()

  return (
    <Panel glow="cyan" className="flex flex-col gap-4 p-5" aria-labelledby="system-status-title">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="size-4 text-cyan" aria-hidden="true" />
          <h2 id="system-status-title" className="text-xs font-semibold uppercase tracking-wider text-foreground">
            System status
          </h2>
        </div>
        {data && <StatusPill tone="success">Live</StatusPill>}
      </div>

      <PanelState error={error} isLoading={isLoading} rows={4}>
        {data && (
          <dl className="flex flex-col divide-y divide-border/60">
            <StatusRow icon={Workflow} label="Scheduler" status={data.scheduler?.status} />
            <StatusRow icon={Activity} label="SonarQube" status={data.sonarqube?.status} />
            <ValueRow icon={Box} label="Omega Runs" value={`${formatNumber(data.omegaRuns)} recorded`} />
            <ValueRow icon={FileText} label="Reports" value={`${formatNumber(data.reports)} available`} />
          </dl>
        )}
      </PanelState>
    </Panel>
  )
}

function StatusRow({ icon: Icon, label, status }: { icon: typeof Box; label: string; status?: string }) {
  const tone = toneFor(status)
  const color =
    tone === 'success'
      ? 'text-success'
      : tone === 'danger'
        ? 'text-danger'
        : tone === 'warning'
          ? 'text-warning'
          : 'text-muted-foreground'

  return (
    <div className="flex items-center justify-between py-2.5">
      <dt className="flex items-center gap-3 text-sm text-muted-foreground">
        <Icon className="size-4 text-cyan" aria-hidden="true" />
        {label}
      </dt>
      <dd className={`flex items-center gap-2 text-sm font-medium ${color}`}>
        <StatusDot tone={tone} />
        {titleCase(status)}
      </dd>
    </div>
  )
}

function ValueRow({ icon: Icon, label, value }: { icon: typeof Box; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <dt className="flex items-center gap-3 text-sm text-muted-foreground">
        <Icon className="size-4 text-cyan" aria-hidden="true" />
        {label}
      </dt>
      <dd className="text-sm font-medium text-foreground">{value}</dd>
    </div>
  )
}
