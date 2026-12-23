
export type DashboardSonarConfig = {
  repository: string;
  branch: string;
  projectFolder: string;
  analysisEnabled: boolean;
  confirmedForAnalysis: boolean;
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
  creationDate?: string;
};

const SONAR_HOST = "https://sonarcloud.io";

function getSonarCredentials() {
  const token =
    process.env.NIGHTGUARD_DASHBOARD_SONAR_TOKEN ||
    process.env.SONAR_TOKEN ||
    "";

  const organization =
    process.env.NIGHTGUARD_DASHBOARD_SONAR_ORGANIZATION || "";

  const projectKey =
    process.env.NIGHTGUARD_DASHBOARD_SONAR_PROJECT_KEY || "";

  if (!token || !organization || !projectKey) {
    throw new Error("Dashboard SonarQube credentials are not configured.");
  }

  return { token, organization, projectKey };
}

async function sonarGet<T>(
  endpoint: string,
  params: Record<string, string>,
  token: string
): Promise<T> {
  const url = new URL(endpoint, SONAR_HOST);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json"
    },
    redirect: "error",
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok) {
    throw new Error(`SonarCloud returned HTTP ${response.status}.`);
  }

  return await response.json() as T;
}

export async function getDashboardSonarStatus(
  config: DashboardSonarConfig
) {
  if (!config.analysisEnabled || !config.confirmedForAnalysis) {
    throw new Error(
      "Repository analysis must be enabled and GitHub access verified first."
    );
  }

  const { token, organization, projectKey } = getSonarCredentials();

  const [componentResult, issuesResult, qualityResult] =
    await Promise.all([
      sonarGet<{
        component?: {
          key?: string;
          name?: string;
          qualifier?: string;
        };
      }>(
        "/api/components/show",
        { component: projectKey },
        token
      ),

      sonarGet<{
        total?: number;
        paging?: { total?: number };
        issues?: SonarIssue[];
      }>(
        "/api/issues/search",
        {
          componentKeys: projectKey,
          p: "1",
          ps: "50",
          resolved: "false"
        },
        token
      ),

      sonarGet<{
        projectStatus?: {
          status?: string;
          conditions?: Array<{
            metricKey?: string;
            comparator?: string;
            status?: string;
            actualValue?: string;
            errorThreshold?: string;
          }>;
        };
      }>(
        "/api/qualitygates/project_status",
        { projectKey },
        token
      )
    ]);

  const component = componentResult.component;

  if (!component?.key) {
    throw new Error("SonarCloud did not return the requested project.");
  }

  const issues = Array.isArray(issuesResult.issues)
    ? issuesResult.issues
    : [];

  const totalIssues =
    issuesResult.paging?.total ??
    issuesResult.total ??
    issues.length;

  const severityCounts: Record<string, number> = {};
  const typeCounts: Record<string, number> = {};

  for (const issue of issues) {
    const severity = issue.severity || "UNKNOWN";
    const type = issue.type || "UNKNOWN";

    severityCounts[severity] = (severityCounts[severity] || 0) + 1;
    typeCounts[type] = (typeCounts[type] || 0) + 1;
  }

  let latestAnalysis: string | null = null;

  try {
    const analysisResult = await sonarGet<{
      analyses?: Array<{ date?: string }>;
    }>(
      "/api/project_analyses/search",
      {
        project: projectKey,
        ps: "1"
      },
      token
    );

    latestAnalysis = analysisResult.analyses?.[0]?.date || null;
  } catch {
    // Analysis history is supplementary. Keep the other results usable.
  }

  return {
    connected: true,
    provider: "SonarCloud",
    organization,
    projectKey,
    projectName: component.name || component.key,
    repository: config.repository,
    branch: config.branch,
    projectFolder: config.projectFolder,
    qualityGate: qualityResult.projectStatus?.status || "UNKNOWN",
    qualityGateConditions:
      qualityResult.projectStatus?.conditions || [],
    totalIssues,
    returnedIssues: issues.length,
    issueCountsBySeverity: severityCounts,
    issueCountsByType: typeCounts,
    issues: issues.map(issue => ({
      key: issue.key || null,
      rule: issue.rule || null,
      severity: issue.severity || "UNKNOWN",
      type: issue.type || "UNKNOWN",
      message: issue.message || "",
      component: issue.component || null,
      line: issue.line ?? null,
      status: issue.status || null,
      creationDate: issue.creationDate || null
    })),
    latestAnalysis,
    fetchedAt: new Date().toISOString()
  };
}
