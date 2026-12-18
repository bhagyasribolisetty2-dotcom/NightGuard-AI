import { GitHubClient } from "./integrations/github.js";

const repository = process.env.NIGHTGUARD_GITHUB_REPO;

if (!repository) {
  throw new Error("Missing NIGHTGUARD_GITHUB_REPO");
}

const github = new GitHubClient(
  repository,
  process.cwd()
);

const repo = await github.getRepository();

console.log("[GITHUB] Connection verified");
console.log("[GITHUB] Repository:", repo.nameWithOwner);
console.log("[GITHUB] Default branch:", repo.defaultBranchRef.name);
console.log("[GITHUB] Permission:", repo.viewerPermission);

const pr = await github.getPullRequest(2);

console.log("[GITHUB] Pull request:", pr.number);
console.log("[GITHUB] State:", pr.state);
console.log("[GITHUB] Head revision:", pr.headRefOid);
console.log("[GITHUB] URL:", pr.url);
