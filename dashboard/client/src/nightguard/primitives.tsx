import { AlertTriangle, Inbox, PlugZap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { Tone } from '@/lib/nightguard/format'
import type { ApiError } from '@/lib/nightguard/api'

export type Glow = 'cyan' | 'violet' | 'blue' | 'success' | 'danger' | 'warning'

export function Panel({
  glow = 'blue',
  hover = false,
  className,
  children,
  as: Tag = 'section',
  ...rest
}: {
  glow?: Glow
  hover?: boolean
  className?: string
  children: ReactNode
  as?: 'section' | 'article' | 'div'
  'aria-labelledby'?: string
}) {
  return (
    <Tag className={cn('ng-panel', `ng-glow-${glow}`, hover && 'ng-panel-hover', className)} {...rest}>
      {children}
    </Tag>
  )
}

export function PanelHeader({
  icon: Icon,
  eyebrow,
  title,
  id,
  action,
  glow = 'cyan',
}: {
  icon: LucideIcon
  eyebrow: string
  title?: string
  id?: string
  action?: ReactNode
  glow?: Glow
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex flex-col gap-1">
        <div className={cn('flex items-center gap-2', `ng-glow-${glow}`)}>
          <Icon className="size-4 text-[var(--glow)]" aria-hidden="true" />
          <h2 id={id} className="text-xs font-semibold uppercase tracking-wider text-foreground">
            {eyebrow}
          </h2>
        </div>
        {title && <p className="text-base font-semibold text-foreground">{title}</p>}
      </div>
      {action}
    </div>
  )
}

const TONE_CLASS: Record<Tone, string> = {
  success: 'bg-success/12 text-success border-success/35',
  danger: 'bg-danger/12 text-danger border-danger/35',
  warning: 'bg-warning/12 text-warning border-warning/35',
  info: 'bg-cyan/12 text-cyan border-cyan/35',
  muted: 'bg-muted text-muted-foreground border-border',
}

export function StatusPill({ tone, children, dot = true, className }: { tone: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium',
        TONE_CLASS[tone],
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  )
}

export function StatusDot({ tone }: { tone: Tone }) {
  const color = {
    success: 'text-success',
    danger: 'text-danger',
    warning: 'text-warning',
    info: 'text-cyan',
    muted: 'text-muted-foreground',
  }[tone]
  return (
    <span className={cn('ng-pulse-dot inline-block size-2 rounded-full bg-current', color)} aria-hidden="true" />
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-secondary/80', className)} aria-hidden="true" />
}

export function PanelState({
  error,
  isLoading,
  isEmpty,
  emptyLabel = 'No records yet',
  rows = 3,
  children,
}: {
  error?: ApiError
  isLoading?: boolean
  isEmpty?: boolean
  emptyLabel?: string
  rows?: number
  children: ReactNode
}) {
  if (isLoading) {
    return (
      <div className="flex flex-col gap-2 py-2" role="status" aria-label="Loading">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    )
  }
  if (error) {
    const notConnected = error.status === 503
    const Icon = notConnected ? PlugZap : AlertTriangle
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-6 text-center" role="alert">
        <Icon className={cn('size-5', notConnected ? 'text-warning' : 'text-danger')} aria-hidden="true" />
        <p className="text-sm font-medium text-foreground">{notConnected ? 'API not connected' : 'Unable to load data'}</p>
        <p className="max-w-xs text-pretty text-xs leading-relaxed text-muted-foreground">{error.message}</p>
      </div>
    )
  }
  if (isEmpty) {
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
        <Inbox className="size-5 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{emptyLabel}</p>
      </div>
    )
  }
  return <>{children}</>
}

export function Sparkline({ values, color, className }: { values: number[]; color: string; className?: string }) {
  if (values.length < 2) return <div className={cn('h-8', className)} aria-hidden="true" />
  const w = 120
  const h = 32
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 3 - ((v - min) / range) * (h - 6)] as const)
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const id = `spark-${color.replace(/[^a-z0-9]/gi, '')}`
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cn('h-8 w-full', className)} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${h} ${line} ${w},${h}`} fill={`url(#${id})`} />
      <polyline points={line} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function SuccessRing({ value }: { value: number | null }) {
  const r = 52
  const c = 2 * Math.PI * r
  const pct = value ?? 0
  return (
    <div className="relative size-36 shrink-0">
      <svg viewBox="0 0 128 128" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="64" cy="64" r={r} fill="none" stroke="var(--secondary)" strokeWidth="12" />
        <circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke="var(--ng-success)"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (pct / 100) * c}
          style={{ filter: 'drop-shadow(0 0 6px rgb(34 197 94 / 0.6))', transition: 'stroke-dashoffset 0.8s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-3xl font-semibold tabular-nums text-foreground">
          {value === null ? '—' : value}
          {value !== null && <sup className="ml-0.5 text-sm font-medium text-muted-foreground">%</sup>}
        </span>
      </div>
    </div>
  )
}
