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

export interface QualityGateResponse {
  projectStatus: {
    status: string;
    conditions: unknown[];
  };
}
