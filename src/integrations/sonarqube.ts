import type { AnalysisRevision } from "../agents/revision.js";

import type {
  AnalysisTarget,
  SonarIssue,
  SonarIssueResponse,
  QualityGateResponse
} from "../types/issue.js";

const DEFAULT_TARGET: AnalysisTarget = { kind: "default" };

export class SonarQubeClient {
  private readonly token: string;
  private readonly project: string;
  private readonly organization: string;

  constructor() {
    this.token = process.env.SONAR_TOKEN ?? "";
    this.project = process.env.SONAR_PROJECT_KEY ?? "";
    this.organization = process.env.SONAR_ORGANIZATION ?? "";

    if (!this.token || !this.project || !this.organization) {
      throw new Error("Missing SonarQube environment variables");
    }
  }

  private targetParams(
    target: AnalysisTarget
  ): Record<string, string> {
    if (target.kind === "pullRequest") {
      return { pullRequest: target.id };
    }

    if (target.kind === "branch") {
      return { branch: target.name };
    }

    return {};
  }

  private async request<T>(
    endpoint: string,
    params: Record<string, string> = {}
  ): Promise<T> {
    const url = new URL(endpoint, "https://sonarcloud.io");

    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/json"
      },
      redirect: "error",
      signal: AbortSignal.timeout(30000)
    });

    if (!response.ok) {
      throw new Error(`SonarQube API error: ${response.status}`);
    }

    return await response.json() as T;
  }

  async getLatestAnalysis(
    target: AnalysisTarget = DEFAULT_TARGET
  ): Promise<AnalysisRevision | null> {
    // PR revision metadata is not yet verified.
    if (target.kind === "pullRequest") {
      return null;
    }

    const result = await this.request<{
      analyses: AnalysisRevision[];
    }>(
      "/api/project_analyses/search",
      {
        project: this.project,
        ps: "1",
        ...this.targetParams(target)
      }
    );

    const analysis = result.analyses?.[0];

    if (
      !analysis ||
      !analysis.key ||
      !/^[a-f0-9]{40}$/.test(analysis.revision)
    ) {
      return null;
    }

    return {
      key: analysis.key,
      revision: analysis.revision,
      date: analysis.date
    };
  }

  async getPullRequestAnalysis(number: number) {
    if (!Number.isSafeInteger(number) || number < 1) {
      throw new Error("Invalid SonarQube PR number");
    }

    const response = await this.request<{
      pullRequests: {
        key: string;
        branch: string;
        base: string;
        target: string;
        url: string;
        analysisDate: string;
        commit?: { sha: string };
        status?: { qualityGateStatus: string };
      }[];
    }>(
      "/api/project_pull_requests/list",
      { project: this.project }
    );

    const matches = response.pullRequests.filter(
      pr => pr.key === String(number)
    );

    if (matches.length === 0) {
      return null;
    }

    if (matches.length !== 1) {
      throw new Error("Ambiguous SonarQube PR analysis");
    }

    const pr = matches[0];

    if (
      !pr.commit ||
      !/^[a-f0-9]{40}$/.test(pr.commit.sha) ||
      !Number.isFinite(Date.parse(pr.analysisDate)) ||
      !pr.status ||
      !["OK", "ERROR", "NONE", "WARN"].includes(
        pr.status.qualityGateStatus
      )
    ) {
      throw new Error("Invalid SonarQube PR analysis");
    }

    return {
      pullRequest: number,
      branch: pr.branch,
      base: pr.base,
      target: pr.target,
      url: pr.url,
      revision: pr.commit.sha,
      qualityGate: pr.status.qualityGateStatus,
      analysisDate: pr.analysisDate
    };
  }

  async getIssues(
    target: AnalysisTarget = DEFAULT_TARGET
  ): Promise<SonarIssue[]> {
    const issues: SonarIssue[] = [];

    for (let page = 1; page <= 20; page++) {
      const result = await this.request<SonarIssueResponse>(
        "/api/issues/search",
        {
          componentKeys: this.project,
          organization: this.organization,
          resolved: "false",
          ps: "100",
          p: String(page),
          ...this.targetParams(target)
        }
      );

      issues.push(...result.issues);

      if (issues.length >= result.paging.total) {
        return issues;
      }

      if (result.issues.length === 0) {
        throw new Error("Incomplete SonarQube issue response");
      }
    }

    throw new Error("Issue retrieval exceeded pagination limit");
  }

  async getQualityGate(
    target: AnalysisTarget = DEFAULT_TARGET
  ): Promise<QualityGateResponse> {
    return this.request<QualityGateResponse>(
      "/api/qualitygates/project_status",
      {
        projectKey: this.project,
        ...this.targetParams(target)
      }
    );
  }
}
