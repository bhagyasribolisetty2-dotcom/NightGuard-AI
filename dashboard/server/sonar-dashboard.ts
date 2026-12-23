
import express, { Request, Response, Router } from "express";

export type SonarDashboardConfig = {
  repository: string;
  branch: string;
  projectFolder: string;
  analysisEnabled: boolean;
  repairEnabled: boolean;
  publishingEnabled: false;
  confirmedForAnalysis: boolean;
  updatedAt: string;
};

type SonarIssue = {
  key?: string;
  rule?: string;
  severity?: string;
  type?: string;
  message?: string;
  component?: string;
  line?: number;
  status?: string;
};

type SonarIssuesResponse = {
  total?: number;
  issues?: SonarIssue[];
};

type SonarQualityGateResponse = {
  projectStatus?: {
    status?: string;
    conditions?: Array<{
      status?: string;
      metricKey?: string;
      comparator?: string;
      errorThreshold?: string;
      actualValue?: string;
    }>;
    ignoredConditions?: boolean;
  };
};

type SonarConfiguration = {
  token: string;
  organization: string;
  projectKey: string;
  repository: string;
};

function getSonarConfiguration(): SonarConfiguration | null {
  const token =
    process.env.NIGHTGUARD_DASHBOARD_SONAR_TOKEN ||
    process.env.SONAR_TOKEN ||
    "";

  const organization =
    process.env.NIGHTGUARD_DASHBOARD_SONAR_ORGANIZATION || "";

  const projectKey =
    process.env.NIGHTGUARD_DASHBOARD_SONAR_PROJECT_KEY || "";

  const repository =
    process.env.NIGHTGUARD_DASHBOARD_SONAR_REPOSITORY || "";

  if (!token || !organization || !projectKey || !repository) {
    return null;
  }

  return { token, organization, projectKey, repository };
}

async function sonarRequest<T>(
  configuration: SonarConfiguration,
  endpoint: string,
  parameters: Record<string, string>,
): Promise<T> {
  const url = new URL(endpoint, "https://sonarcloud.io");

  for (const [key, value] of Object.entries(parameters)) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${configuration.token}`,
      Accept: "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    throw new Error(`SonarQube request failed: HTTP ${response.status}`);
  }

  return (await response.json()) as T;
}

function normalizeIssue(issue: SonarIssue) {
  return {
    key: issue.key ?? "",
    rule: issue.rule ?? "Unknown rule",
    severity: issue.severity ?? "UNKNOWN",
    type: issue.type ?? "UNKNOWN",
    message: issue.message ?? "No description available",
    component: issue.component ?? "",
    line: issue.line ?? null,
    status: issue.status ?? "UNKNOWN",
  };
}

function belongsToProjectFolder(
  issue: SonarIssue,
  projectKey: string,
  projectFolder: string,
): boolean {
  const component = issue.component ?? "";
  const prefix = `${projectKey}:`;

  const filePath = component.startsWith(prefix)
    ? component.slice(prefix.length)
    : component;

  const folder = projectFolder
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");

  const normalizedPath = filePath.replace(/\\/g, "/");

  return (
    normalizedPath === folder ||
    normalizedPath.startsWith(`${folder}/`)
  );
}

export function createSonarDashboardRouter(options: {
  readConfig: () => SonarDashboardConfig | null;
  isAllowedOrigin: (req: Request) => boolean;
}): Router {
  const router = express.Router();

  router.get(
    "/summary",
    async (req: Request, res: Response): Promise<void> => {
      res.setHeader("Cache-Control", "no-store");

      if (!options.isAllowedOrigin(req)) {
        res.status(403).json({
          error: "Dashboard origin is not allowed.",
        });
        return;
      }

      const dashboardConfig = options.readConfig();

      if (!dashboardConfig) {
        res.status(400).json({
          error: "Configure a repository first.",
        });
        return;
      }

      if (!dashboardConfig.analysisEnabled) {
        res.status(403).json({
          error: "Analysis is disabled.",
        });
        return;
      }

      if (!dashboardConfig.confirmedForAnalysis) {
        res.status(403).json({
          error: "Verify GitHub repository access first.",
        });
        return;
      }

      const configuration = getSonarConfiguration();

      if (!configuration) {
        res.status(503).json({
          error: "SonarQube configuration is incomplete.",
        });
        return;
      }

      if (dashboardConfig.repository !== configuration.repository) {
        res.status(403).json({
          error: "Selected repository does not match SonarQube configuration.",
        });
        return;
      }

      try {
        const issueParameters: Record<string, string> = {
          componentKeys: configuration.projectKey,
          ps: "500",
          p: "1",
        };

        if (dashboardConfig.branch) {
          issueParameters.branch = dashboardConfig.branch;
        }

        const qualityGateParameters: Record<string, string> = {
          projectKey: configuration.projectKey,
        };

        if (dashboardConfig.branch) {
          qualityGateParameters.branch = dashboardConfig.branch;
        }

        const [issuesResponse, qualityGateResponse] = await Promise.all([
          sonarRequest<SonarIssuesResponse>(
            configuration,
            "/api/issues/search",
            issueParameters,
          ),
          sonarRequest<SonarQualityGateResponse>(
            configuration,
            "/api/qualitygates/project_status",
            qualityGateParameters,
          ),
        ]);

        const allIssues = Array.isArray(issuesResponse.issues)
          ? issuesResponse.issues
          : [];

        const folderIssues = allIssues.filter((issue) =>
          belongsToProjectFolder(
            issue,
            configuration.projectKey,
            dashboardConfig.projectFolder,
          ),
        );

        const severityCounts: Record<string, number> = {};
        const typeCounts: Record<string, number> = {};

        for (const issue of folderIssues) {
          const severity = issue.severity ?? "UNKNOWN";
          const type = issue.type ?? "UNKNOWN";

          severityCounts[severity] =
            (severityCounts[severity] ?? 0) + 1;

          typeCounts[type] = (typeCounts[type] ?? 0) + 1;
        }

        const projectStatus = qualityGateResponse.projectStatus;

        res.json({
          connected: true,
          source: "SonarQube Cloud",
          organization: configuration.organization,
          projectKey: configuration.projectKey,
          repository: configuration.repository,
          branch: dashboardConfig.branch,
          projectFolder: dashboardConfig.projectFolder,
          retrievedAt: new Date().toISOString(),

          analysis: {
            existingResultsOnly: true,
            totalIssues: folderIssues.length,
            returnedIssues: folderIssues.length,
            projectTotalIssues: issuesResponse.total ?? allIssues.length,
            severityCounts,
            typeCounts,
            issues: folderIssues.map(normalizeIssue),
          },

          qualityGate: {
            status: projectStatus?.status ?? "UNKNOWN",
            conditions: projectStatus?.conditions ?? [],
            ignoredConditions:
              projectStatus?.ignoredConditions ?? false,
            scope: "SonarQube project/branch level",
          },
        });
      } catch (error) {
        console.error(
          "[NightGuard] SonarQube request failed:",
          error instanceof Error ? error.message : "Unknown error",
        );

        res.status(502).json({
          error: "Could not retrieve SonarQube analysis.",
        });
      }
    },
  );

  return router;
}
