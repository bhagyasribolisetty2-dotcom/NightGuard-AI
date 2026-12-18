export interface RemotePublishEvidence {
  repository: string;
  defaultBranch: string;
  branch: string;
  baseCommit: string;
  commit: string;
  remoteBaseCommit: string;
  remoteRepairCommit: string | null;
  localVerified: boolean;
}

export function decideRemotePublish(
  evidence: RemotePublishEvidence
) {
  const validRevision = (value: string) =>
    /^[a-f0-9]{40}$/.test(value);

  if (
    !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/
      .test(evidence.repository)
  ) {
    throw new Error("Invalid repository identity");
  }

  if (evidence.localVerified !== true) {
    throw new Error("Local verification required");
  }

  if (
    evidence.defaultBranch !== "main" ||
    !/^repair\/[a-zA-Z0-9_-]+$/.test(evidence.branch)
  ) {
    throw new Error("Unsafe remote branch");
  }

  if (
    !validRevision(evidence.baseCommit) ||
    !validRevision(evidence.commit) ||
    !validRevision(evidence.remoteBaseCommit) ||
    evidence.commit === evidence.baseCommit
  ) {
    throw new Error("Invalid commit revision");
  }

  if (
    evidence.remoteBaseCommit !== evidence.baseCommit
  ) {
    throw new Error("Remote base revision changed");
  }

  if (
    evidence.remoteRepairCommit !== null &&
    evidence.remoteRepairCommit !== evidence.commit
  ) {
    throw new Error("Remote repair branch conflict");
  }

  return {
    action: evidence.remoteRepairCommit === evidence.commit
      ? "reuse_existing_branch"
      : "push_new_branch",
    repository: evidence.repository,
    base: evidence.defaultBranch,
    branch: evidence.branch,
    commit: evidence.commit,
    draft: true,
    mergeAllowed: false
  };
}
