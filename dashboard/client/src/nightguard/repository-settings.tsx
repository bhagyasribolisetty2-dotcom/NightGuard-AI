
'use client'

import { useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  FolderGit2,
  GitBranch,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'

import {
  disconnectGitHub,
  saveDashboardConfig,
  useDashboardConfig,
  useGitHubRepositories,
  useGitHubStatus,
  verifyGitHubAccess,
} from '@/lib/nightguard/api'

export function RepositorySettings() {
  const {
    data: githubStatus,
    error: githubStatusError,
    mutate: mutateGitHubStatus,
  } = useGitHubStatus()

  const {
    data,
    error,
    isLoading,
    mutate,
  } = useGitHubRepositories()

  const {
    data: savedConfig,
    error: configError,
    isLoading: configLoading,
    mutate: mutateConfig,
  } = useDashboardConfig()

  const [verification, setVerification] = useState<{
    accessible: boolean
    path?: string
    type?: string
    error?: string
  } | null>(null)

  const [disconnecting, setDisconnecting] = useState(false)
  const [connectionError, setConnectionError] = useState('')

  const [selected, setSelected] = useState('')
  const [branch, setBranch] = useState('main')
  const [projectFolder, setProjectFolder] = useState('')

  const [analysisEnabled, setAnalysisEnabled] = useState(true)

  const [saving, setSaving] = useState(false)
  const [verifying, setVerifying] = useState(false)

  const [message, setMessage] = useState('')
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    if (!savedConfig) return

    setSelected(savedConfig.repository)
    setBranch(savedConfig.branch)
    setProjectFolder(savedConfig.projectFolder)
    setAnalysisEnabled(savedConfig.analysisEnabled)
  }, [savedConfig])

  async function handleDisconnect() {
    setDisconnecting(true)
    setConnectionError('')

    try {
      await disconnectGitHub()

      await mutateGitHubStatus()
      await mutate()
      await mutateConfig()

      setSelected('')
      setProjectFolder('')
      setVerification(null)
      setMessage('')
      setSaveError('')
    } catch (error) {
      setConnectionError(
        error instanceof Error
          ? error.message
          : 'Could not disconnect GitHub.',
      )
    } finally {
      setDisconnecting(false)
    }
  }

  async function handleSave() {
    setMessage('')
    setSaveError('')
    setVerification(null)

    if (!githubStatus?.connected) {
      setSaveError('Connect your GitHub account before sending a repository.')
      return
    }

    if (!selected || !branch.trim() || !projectFolder.trim()) {
      setSaveError(
        'Select a repository and provide its branch and project folder.',
      )
      return
    }

    if (!analysisEnabled) {
      setSaveError(
        'Enable repository analysis before sending the repository.',
      )
      return
    }

    setSaving(true)
    setVerifying(true)

    try {
      await saveDashboardConfig({
        repository: selected,
        branch: branch.trim(),
        projectFolder: projectFolder.trim(),
        analysisEnabled: true,
        repairEnabled: false,
      })

      await mutateConfig()

      const result = await verifyGitHubAccess()

      setVerification(result)

      if (!result.accessible) {
        throw new Error(
          result.error ||
            'Repository was saved, but GitHub access verification failed.',
        )
      }

      await mutateConfig()

      setMessage(
        `Repository sent and verified successfully: ${selected}`,
      )
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : 'Could not send and verify the repository.',
      )
    } finally {
      setSaving(false)
      setVerifying(false)
    }
  }

  const busy = isLoading || configLoading || !githubStatus

  return (
    <section className="flex flex-col gap-5">

      {/* Repository heading */}
      <div className="ng-panel flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="ng-icon-tile size-11 shrink-0">
            <FolderGit2 className="size-5" aria-hidden="true" />
          </div>

          <div>
            <h2 className="text-base font-semibold text-foreground">
              GitHub repositories
            </h2>

            <p className="mt-1 text-sm text-muted-foreground">
              Configure the repository and project folder NightGuard should inspect.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void mutate()}
          disabled={isLoading}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-foreground transition hover:bg-muted disabled:opacity-50"
        >
          <RefreshCw
            className={`size-4 ${isLoading ? 'animate-spin' : ''}`}
          />
          Refresh
        </button>
      </div>

      {/* GitHub connection */}
      <div className="ng-panel flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <ShieldCheck className="size-5 shrink-0 text-emerald-400" />

          <div>
            <p className="text-sm font-medium text-foreground">
              {githubStatus?.connected
                ? `Connected to GitHub as ${githubStatus.account}`
                : 'GitHub App connection'}
            </p>

            <p className="text-xs text-muted-foreground">
              {githubStatus?.connected
                ? 'Repository access is provided by your installed NightGuard AI GitHub App.'
                : 'Connect your GitHub account to discover authorized repositories.'}
            </p>
          </div>
        </div>

        {githubStatus?.connected ? (
          <button
            type="button"
            onClick={() => void handleDisconnect()}
            disabled={disconnecting}
            className="rounded-lg border border-border px-4 py-2 text-sm text-foreground hover:bg-muted disabled:opacity-50"
          >
            {disconnecting ? 'Disconnecting…' : 'Disconnect'}
          </button>
        ) : (
          <a
            href="/api/github/authorize"
            className="rounded-lg bg-cyan px-4 py-2 text-center text-sm font-semibold text-slate-950 hover:opacity-90"
          >
            Connect GitHub
          </a>
        )}
      </div>

      {(githubStatusError || connectionError) && (
        <p role="alert" className="text-sm text-red-400">
          {connectionError || 'Could not check GitHub connection status.'}
        </p>
      )}

      {/* Loading */}
      {busy && (
        <div className="ng-panel p-6 text-center text-sm text-muted-foreground">
          Loading repository configuration…
        </div>
      )}

      {/* Loading errors */}
      {(error || configError) && (
        <div className="ng-panel flex items-start gap-3 border border-red-500/30 p-5">
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-red-400" />

          <div>
            <p className="font-medium text-foreground">
              Could not load configuration
            </p>

            <p className="mt-1 text-sm text-muted-foreground">
              Check the dashboard API and GitHub App connection, then refresh.
            </p>
          </div>
        </div>
      )}

      {/* Empty repository list */}
      {!busy && !error && data && data.length === 0 && (
        <div className="ng-panel p-6 text-center text-sm text-muted-foreground">
          No repositories were returned by GitHub.
        </div>
      )}

      {/* Repository list */}
      {!busy && !error && data && data.length > 0 && (
        <>
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              {data.length} repositories found
            </p>

            <span className="text-xs text-muted-foreground">
              Choose one repository
            </span>
          </div>

          <div className="grid gap-3">
            {data.map((repo) => {
              const isSelected = selected === repo.nameWithOwner

              return (
                <article
                  key={repo.nameWithOwner}
                  className={`ng-panel flex flex-col gap-4 p-4 transition sm:flex-row sm:items-center sm:justify-between ${
                    isSelected
                      ? 'border border-cyan/60 bg-cyan/5'
                      : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <FolderGit2 className="size-4 shrink-0 text-cyan" />

                      <h3 className="break-all text-sm font-semibold text-foreground">
                        {repo.nameWithOwner}
                      </h3>

                      <span className="rounded-md border border-border px-2 py-0.5 text-[10px] uppercase text-muted-foreground">
                        {repo.isPrivate ? (
                          <span className="inline-flex items-center gap-1">
                            <Lock className="size-3" />
                            Private
                          </span>
                        ) : (
                          'Public'
                        )}
                      </span>
                    </div>

                    <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                      {repo.description || 'No description provided.'}
                    </p>

                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <GitBranch className="size-3.5" />
                        Default: {repo.defaultBranch ?? 'Unknown'}
                      </span>

                      <span>
                        App access: {repo.viewerPermission === 'NONE'
                          ? 'Installed'
                          : repo.viewerPermission}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelected(repo.nameWithOwner)
                      setBranch(repo.defaultBranch || 'main')
                      setVerification(null)
                      setMessage('')
                      setSaveError('')
                    }}
                    className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition ${
                      isSelected
                        ? 'border-cyan/50 bg-cyan/10 text-cyan'
                        : 'border-border text-foreground hover:bg-muted'
                    }`}
                  >
                    {isSelected ? (
                      <>
                        <Check className="size-4" />
                        Selected
                      </>
                    ) : (
                      'Select repository'
                    )}
                  </button>
                </article>
              )
            })}
          </div>

          {/* Repository configuration */}
          <div className="ng-panel flex flex-col gap-5 p-5">

            <div>
              <h3 className="text-base font-semibold text-foreground">
                Repository scope
              </h3>

              <p className="mt-1 text-sm text-muted-foreground">
                Choose the branch and folder to use for the configured workflow.
              </p>
            </div>

            <label className="flex flex-col gap-2 text-sm">
              <span className="font-medium text-foreground">
                Branch
              </span>

              <input
                value={branch}
                onChange={(event) => {
                  setBranch(event.target.value)
                  setVerification(null)
                }}
                placeholder="main"
                className="rounded-lg border border-border bg-background px-3 py-2 text-foreground outline-none focus:border-cyan"
              />
            </label>

            <label className="flex flex-col gap-2 text-sm">
              <span className="font-medium text-foreground">
                Project folder (relative to repository root)
              </span>

              <input
                value={projectFolder}
                onChange={(event) => {
                  setProjectFolder(event.target.value)
                  setVerification(null)
                }}
                placeholder="WebDev-L2-TributePage"
                className="rounded-lg border border-border bg-background px-3 py-2 text-foreground outline-none focus:border-cyan"
              />
            </label>

            {/* Workflow permissions */}
            <div className="rounded-lg border border-border p-4">
              <p className="text-sm font-medium text-foreground">
                Workflow permissions
              </p>

              <label className="mt-3 flex items-center gap-3 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={analysisEnabled}
                  onChange={(event) => setAnalysisEnabled(event.target.checked)}
                  className="size-4 accent-cyan"
                />

                Allow repository analysis
              </label>

              <div className="mt-3 flex items-center gap-3 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={false}
                  disabled
                  className="size-4 accent-cyan"
                />

                Repair attempts disabled
              </div>

              <p className="mt-3 text-xs text-muted-foreground">
                Publishing, merging and repair attempts remain disabled.
                Sending the repository does not start monitoring or authorize a repair run.
              </p>
            </div>

            {/* Feedback */}
            {saveError && (
              <p role="alert" className="text-sm text-red-400">
                <AlertCircle className="mr-1 inline size-4" />
                {saveError}
              </p>
            )}

            {message && (
              <p role="status" className="text-sm text-emerald-400">
                <Check className="mr-1 inline size-4" />
                {message}
              </p>
            )}

            {/* Verification result */}
            {verification?.accessible && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                <p role="status" className="text-sm text-emerald-400">
                  <Check className="mr-1 inline size-4" />
                  GitHub access verified successfully.
                </p>

                <p className="mt-1 text-xs text-muted-foreground">
                  {verification.path} ({verification.type})
                </p>
              </div>
            )}

            {verification && !verification.accessible && (
              <p role="alert" className="text-sm text-red-400">
                <AlertCircle className="mr-1 inline size-4" />
                {verification.error ||
                  'GitHub could not access the selected folder.'}
              </p>
            )}

            {/* Send repository */}
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={
                saving ||
                !selected ||
                !analysisEnabled ||
                !projectFolder.trim() ||
                !branch.trim() ||
                !githubStatus?.connected
              }
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan px-4 py-3 text-sm font-semibold text-slate-950 transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FolderGit2 className="size-4" />

              {saving
                ? verifying
                  ? 'Verifying repository…'
                  : 'Sending repository…'
                : 'Send Repository'}
            </button>

          </div>
        </>
      )}
    </section>
  )
}
