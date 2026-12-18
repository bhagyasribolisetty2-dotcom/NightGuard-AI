export type AnalysisTarget =
  | { kind: "default" }
  | { kind: "branch"; name: string }
  | { kind: "pullRequest"; id: string };

export interface SonarImpact {
  softwareQuality: string;
  severity: string;
}

export interface SonarIssue {
  key: string;
  rule: string;
  severity?: string;
  component: string;
  project: string;
  line?: number;
  message: string;
  type?: string;
  status?: string;
  effort?: string;
  impacts?: SonarImpact[];
  pullRequest?: string;
}

export interface SonarIssueResponse {
  total: number;
  paging: {
    pageIndex: number;
    pageSize: number;
    total: number;
  };
  issues: SonarIssue[];
}

export interface QualityGateCondition {
  status: string;
  metricKey: string;
  comparator: string;
  errorThreshold?: string;
  actualValue?: string;
  periodIndex?: number;
}

export interface QualityGateResponse {
  projectStatus: {
    status: string;
    conditions: QualityGateCondition[];
  };
}

export interface RepairTask {
  id: string;
  category: "security" | "code" | "coverage" |
    "duplication" | "quality";
  priority: "critical" | "high" | "medium" | "low";
  description: string;
  file?: string;
  line?: number;
  rule?: string;
  issueKey?: string;
  metric?: string;
  actualValue?: string;
  requiredValue?: string;
  requiresReview: boolean;
}
