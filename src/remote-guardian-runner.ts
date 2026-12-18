import {
  validateTrustedEvidence
} from "./agents/trusted-evidence.js";

import { GitHubClient } from "./integrations/github.js";
import { SonarQubeClient } from "./integrations/sonarqube.js";

async function main() {
  const repository = process.env.NIGHTGUARD_GITHUB_REPO;

  if (!repository) {
    throw new Error("Missing GitHub repository");
  }

  const number = Number(process.argv[2]);

  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error("Invalid pull request number");
  }

  const github = new GitHubClient(
    repository,
    process.cwd()
  );

  const sonar = new SonarQubeClient();

  const pr = await github.getPullRequest(number);

  const [runs, checks, analysis] = await Promise.all([
    github.getVerificationRuns(pr.headRefOid),
    github.getCommitChecks(pr.headRefOid),
    sonar.getPullRequestAnalysis(number)
  ]);

  const project = process.env.SONAR_PROJECT_KEY;

  if (!project) {
    throw new Error("Missing SonarQube project");
  }

  const trustedEvidence = validateTrustedEvidence({
    repository,
    project,
    pullRequest: number,
    branch: pr.headRefName,
    commit: pr.headRefOid,
    runs,
    checks,
    analysis
  });

  console.log(JSON.stringify({
    repository,
    pullRequest: pr,
    sonarAnalysis: analysis,
    revisionMatches:
      analysis?.revision === pr.headRefOid,
    trustedEvidence,
    inspectionOnly: true,
    mergeAllowed: false
  }, null, 2));
}

main().catch(() => {
  console.error("[REMOTE GUARDIAN] Evidence retrieval failed");
  process.exitCode = 1;
});
