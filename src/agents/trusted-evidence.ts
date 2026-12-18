import type { GitHubClient } from "../integrations/github.js";
import type { SonarQubeClient } from "../integrations/sonarqube.js";

type Runs = Awaited<
  ReturnType<GitHubClient["getVerificationRuns"]>
>;

type Checks = Awaited<
  ReturnType<GitHubClient["getCommitChecks"]>
>;

type Analysis = Awaited<
  ReturnType<SonarQubeClient["getPullRequestAnalysis"]>
>;

export interface TrustedEvidenceInput {
  repository: string;
  project: string;
  pullRequest: number;
  branch: string;
  commit: string;
  runs: Runs;
  checks: Checks;
  analysis: Analysis;
}

export function validateTrustedEvidence(
  input: TrustedEvidenceInput
) {
  const blocked = (reason: string) => ({
    trusted: false as const,
    reason,
    mergeAllowed: false as const
  });

  if (
    !/^[a-f0-9]{40}$/.test(input.commit) ||
    !Number.isSafeInteger(input.pullRequest) ||
    input.pullRequest < 1
  ) {
    return blocked("Invalid evidence identity");
  }

  if (
    input.runs.total_count !==
      input.runs.workflow_runs.length ||
    input.checks.total_count !==
      input.checks.check_runs.length
  ) {
    return blocked("Incomplete remote evidence");
  }

  const runs = input.runs.workflow_runs.filter(
    run =>
      run.workflow_id === 458123611 &&
      run.path === ".github/workflows/build.yml" &&
      run.event === "pull_request" &&
      run.head_sha === input.commit &&
      run.head_branch === input.branch
  );

  if (runs.length !== 1) {
    return blocked("Missing or ambiguous trusted workflow");
  }

  const run = runs[0];

  const buildChecks = input.checks.check_runs.filter(
    check =>
      check.app?.id === 15368 &&
      check.app?.slug === "github-actions" &&
      check.name === "Build, Test and Analyze" &&
      check.head_sha === input.commit &&
      check.details_url.startsWith(
        `https://github.com/${input.repository}/actions/runs/${run.id}/job/`
      )
  );

  const sonarChecks = input.checks.check_runs.filter(
    check =>
      check.app?.id === 12526 &&
      check.app?.slug === "sonarqubecloud" &&
      check.name === "SonarCloud Code Analysis" &&
      check.head_sha === input.commit
  );

  if (
    buildChecks.length !== 1 ||
    sonarChecks.length !== 1
  ) {
    return blocked("Missing or ambiguous trusted checks");
  }

  const build = buildChecks[0];
  const sonar = sonarChecks[0];

  let url: URL;

  try {
    url = new URL(sonar.details_url);
  } catch {
    return blocked("Invalid SonarQube evidence URL");
  }

  if (
    url.origin !== "https://sonarcloud.io" ||
    url.pathname !== "/dashboard" ||
    url.searchParams.get("id") !== input.project ||
    url.searchParams.get("pullRequest") !==
      String(input.pullRequest)
  ) {
    return blocked("Unexpected SonarQube project or PR");
  }

  const analysis = input.analysis;

  if (
    !analysis ||
    analysis.pullRequest !== input.pullRequest ||
    analysis.branch !== input.branch ||
    analysis.base !== "main" ||
    analysis.target !== "main" ||
    analysis.revision !== input.commit ||
    analysis.url !==
      `https://github.com/${input.repository}/pull/${input.pullRequest}`
  ) {
    return blocked("SonarQube analysis identity mismatch");
  }

  const started = Date.parse(run.created_at);
  const analyzed = Date.parse(analysis.analysisDate);
  const buildCompleted = Date.parse(
    build.completed_at ?? ""
  );
  const sonarCompleted = Date.parse(
    sonar.completed_at ?? ""
  );

  if (
    ![started, analyzed, buildCompleted, sonarCompleted]
      .every(Number.isFinite) ||
    analyzed < started ||
    sonarCompleted < analyzed ||
    buildCompleted < sonarCompleted
  ) {
    return blocked("Missing or inconsistent evidence timestamps");
  }

  if (
    run.status !== "completed" ||
    run.conclusion !== "success" ||
    build.status !== "completed" ||
    build.conclusion !== "success" ||
    sonar.status !== "completed" ||
    sonar.conclusion !== "success" ||
    analysis.qualityGate !== "OK"
  ) {
    return blocked("Remote checks have not all passed");
  }

  return {
    trusted: true as const,
    reason: "Trusted providers verified the exact revision",
    workflowId: run.workflow_id,
    workflowRunId: run.id,
    runAttempt: run.run_attempt,
    buildCheckId: build.id,
    sonarCheckId: sonar.id,
    commit: input.commit,
    analysisDate: analysis.analysisDate,
    mergeAllowed: false as const
  };
}
