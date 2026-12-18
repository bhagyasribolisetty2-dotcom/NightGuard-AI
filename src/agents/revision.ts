export interface AnalysisRevision {
  key: string;
  revision: string;
  date: string;
}

export function verifyRevision(
  before: AnalysisRevision | null,
  after: AnalysisRevision | null,
  localRevision: string
) {
  if (!before || !after) {
    return {
      verified: false,
      reason: "Analysis revision unavailable"
    };
  }

  if (
    before.key !== after.key ||
    before.revision !== after.revision
  ) {
    return {
      verified: false,
      reason: "SonarQube analysis changed during investigation"
    };
  }

  if (
    !/^[a-f0-9]{40}$/.test(after.revision) ||
    after.revision !== localRevision
  ) {
    return {
      verified: false,
      reason: "Analyzed revision does not match repair workspace"
    };
  }

  return {
    verified: true,
    reason: "Analysis and workspace revisions match",
    analysisId: after.key,
    revision: after.revision
  };
}
