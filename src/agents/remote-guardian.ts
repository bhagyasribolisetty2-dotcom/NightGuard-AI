import { GitHubClient } from "../integrations/github.js";
import { SonarQubeClient } from "../integrations/sonarqube.js";
import { validateTrustedEvidence } from "./trusted-evidence.js";
import { evaluateRemoteVerification } from "./remote-verification-policy.js";

export interface RemoteRepairIdentity {
  repository: string;
  pullRequest: number;
  branch: string;
  commit: string;
  baseCommit: string;
}

export async function runRemoteGuardian(
  identity: RemoteRepairIdentity,
  workspace: string
) {
  const result = (status: string, reason: string) => ({
    ...identity,
    agent: "Remote Guardian",
    status,
    reason,
    humanApproval: "not_requested",
    mergeAllowed: false,
    verifiedAt: new Date().toISOString()
  });

  if (
    identity.repository !== process.env.NIGHTGUARD_GITHUB_REPO ||
    !/^repair\/[a-zA-Z0-9_-]+$/.test(identity.branch) ||
    !/^[a-f0-9]{40}$/.test(identity.commit) ||
    !/^[a-f0-9]{40}$/.test(identity.baseCommit) ||
    identity.commit === identity.baseCommit ||
    !Number.isSafeInteger(identity.pullRequest) ||
    identity.pullRequest < 1
  ) {
    return result(
      "verification_blocked",
      "Invalid or unauthorized repair identity"
    );
  }

  const project = process.env.SONAR_PROJECT_KEY;

  if (!project) {
    return result(
      "verification_blocked",
      "Missing SonarQube project"
    );
  }

  console.log("[REMOTE GUARDIAN] Started");
  console.log("[REMOTE GUARDIAN] PR:", identity.pullRequest);

  try {
    const github = new GitHubClient(
      identity.repository,
      workspace
    );

    const sonar = new SonarQubeClient();

    const observe = async () => {
      const [pr, main, branch] = await Promise.all([
        github.getPullRequest(identity.pullRequest),
        github.getBranchRevision("main"),
        github.getBranchRevision(identity.branch)
      ]);

      return { pr, main, branch };
    };

    const before = await observe();

    const safeState = (
      state: Awaited<ReturnType<typeof observe>>
    ) =>
      state.pr.number === identity.pullRequest &&
      state.pr.state === "OPEN" &&
      state.pr.isDraft === true &&
      state.pr.isCrossRepository === false &&
      state.pr.baseRefName === "main" &&
      state.pr.headRefName === identity.branch &&
      state.pr.headRefOid === identity.commit &&
      state.main === identity.baseCommit &&
      state.branch === identity.commit;

    if (!safeState(before)) {
      return result(
        "verification_blocked",
        "PR or remote branch identity mismatch"
      );
    }

    const [runs, checks, analysis] = await Promise.all([
      github.getVerificationRuns(identity.commit),
      github.getCommitChecks(identity.commit),
      sonar.getPullRequestAnalysis(identity.pullRequest)
    ]);

    const candidates = runs.workflow_runs.filter(
      run =>
        run.workflow_id === 458123611 &&
        run.path === ".github/workflows/build.yml" &&
        run.event === "pull_request" &&
        run.head_sha === identity.commit &&
        run.head_branch === identity.branch
    );

    if (candidates.length === 0) {
      return result(
        "verification_pending",
        "Waiting for GitHub workflow"
      );
    }

    if (
      candidates.length !== 1 ||
      runs.total_count !== runs.workflow_runs.length
    ) {
      return result(
        "verification_blocked",
        "Ambiguous workflow evidence"
      );
    }

    const run = candidates[0];

    const policy = evaluateRemoteVerification({
      ...identity,
      observedCommit: before.pr.headRefOid,
      observedBaseCommit: before.main ?? "",
      observedBranch: before.pr.headRefName,
      pullRequestState: before.pr.state,
      isDraft: before.pr.isDraft,
      isCrossRepository: before.pr.isCrossRepository,
      ciStatus: run.status,
      ciConclusion: run.conclusion,
      ciRevision: run.head_sha,
      sonarStatus: analysis?.qualityGate ?? "NONE",
      sonarRevision: analysis?.revision ?? null
    });

    if (policy.status !== "remote_verification_passed") {
      return {
        ...policy,
        agent: "Remote Guardian",
        mergeAllowed: false
      };
    }

    const trusted = validateTrustedEvidence({
      ...identity,
      project,
      runs,
      checks,
      analysis
    });

    if (!trusted.trusted) {
      return result(
        "verification_blocked",
        trusted.reason
      );
    }

    const after = await observe();

    if (!safeState(after)) {
      return result(
        "verification_stale",
        "Remote revisions changed during verification"
      );
    }

    console.log("[REMOTE GUARDIAN] Trusted checks passed");

    return {
      ...policy,
      agent: "Remote Guardian",
      status: "trusted_checks_passed",
      trustedEvidence: trusted,
      humanApproval: "not_requested",
      nextAction: "Validate workflow integrity before requesting approval",
      mergeAllowed: false
    };

  } catch {
    return result(
      "verification_blocked",
      "Remote evidence retrieval failed"
    );
  }
}
