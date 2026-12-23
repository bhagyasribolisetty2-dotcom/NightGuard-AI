import { execFile } from "node:child_process";
import { promisify } from "node:util";

const defaultExecute = promisify(execFile);

export type CommandExecutor = (
  command: string,
  args: string[],
  options: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    encoding: "utf8";
    timeout: number;
    maxBuffer: number;
  }
) => Promise<{ stdout: string }>;


export interface RepositoryInfo {
  nameWithOwner: string;
  defaultBranchRef: {
    name: string;
  };
  viewerPermission: string;
}

export interface PullRequestInfo {
  number: number;
  url: string;
  state: string;
  isDraft: boolean;
  isCrossRepository: boolean;
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
}

export class GitHubClient {
  constructor(
    private readonly repository: string,
    private readonly workspace: string,
    private readonly execute: CommandExecutor = defaultExecute
  ) {
    if (
      !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/
        .test(repository)
    ) {
      throw new Error("Invalid GitHub repository");
    }
  }

  private async request<T>(
    args: string[]
  ): Promise<T> {
    const env: NodeJS.ProcessEnv = {
      PATH: "/usr/bin:/bin",
      GH_PROMPT_DISABLED: "1",
      GH_HOST: "github.com",
      GH_NO_UPDATE_NOTIFIER: "1",
      GH_NO_EXTENSION_UPDATE_NOTIFIER: "1"
    };

    for (const key of [
      "HOME", "USER", "LANG", "LC_ALL"
    ]) {
      if (process.env[key] !== undefined) {
        env[key] = process.env[key];
      }
    }

    const result = await this.execute(
      "/usr/bin/gh",
      args[0] === "repo" && args[1] === "view"
        ? ["repo", "view", this.repository, ...args.slice(2)]
        : [...args, "--repo", this.repository],
      {
        cwd: this.workspace,
        env,
        encoding: "utf8",
        timeout: 30000,
        maxBuffer: 4 * 1024 * 1024
      }
    );

    return JSON.parse(result.stdout) as T;
  }

  async getBranchRevision(
    branch: string
  ): Promise<string | null> {
    if (
      !/^(main|repair\/[a-zA-Z0-9_-]+)$/.test(branch)
    ) {
      throw new Error("Invalid remote branch");
    }

    const env: NodeJS.ProcessEnv = {
      PATH: "/usr/bin:/bin",
      GH_PROMPT_DISABLED: "1",
      GH_HOST: "github.com",
      GH_NO_UPDATE_NOTIFIER: "1"
    };

    if (process.env.HOME) {
      env.HOME = process.env.HOME;
    }

    try {
      const result = await this.execute(
        "/usr/bin/gh",
        [
          "api",
          "--method", "GET",
          "repos/" + this.repository +
            "/git/ref/heads/" + branch
        ],
        {
          cwd: this.workspace,
          env,
          encoding: "utf8",
          timeout: 30000,
          maxBuffer: 1024 * 1024
        }
      );

      const response = JSON.parse(result.stdout);

      if (
        response.ref !== "refs/heads/" + branch ||
        response.object?.type !== "commit" ||
        !/^[a-f0-9]{40}$/.test(
          response.object?.sha ?? ""
        )
      ) {
        throw new Error("Invalid remote revision response");
      }

      return response.object.sha as string;

    } catch (error) {
      const failure = error as {
        stderr?: string;
        code?: number;
      };

      if (
        failure.code === 1 &&
        failure.stderr?.includes("HTTP 404")
      ) {
        return null;
      }

      throw new Error("Remote revision lookup failed");
    }
  }

  private async readApi<T>(endpoint: string): Promise<T> {
    const env: NodeJS.ProcessEnv = {
      PATH: "/usr/bin:/bin",
      GH_PROMPT_DISABLED: "1",
      GH_HOST: "github.com",
      GH_NO_UPDATE_NOTIFIER: "1"
    };

    if (process.env.HOME) {
      env.HOME = process.env.HOME;
    }

    const result = await this.execute(
      "/usr/bin/gh",
      ["api", "--method", "GET", endpoint],
      {
        cwd: this.workspace,
        env,
        encoding: "utf8",
        timeout: 30000,
        maxBuffer: 4 * 1024 * 1024
      }
    );

    return JSON.parse(result.stdout) as T;
  }

  async getVerificationRuns(commit: string) {
    if (!/^[a-f0-9]{40}$/.test(commit)) {
      throw new Error("Invalid workflow revision");
    }

    return this.readApi<{
      total_count: number;
      workflow_runs: {
        id: number;
        workflow_id: number;
        event: string;
        status: string;
        conclusion: string | null;
        head_sha: string;
        head_branch: string;
        path: string;
        run_attempt: number;
        created_at: string;
      }[];
    }>(
      `repos/${this.repository}/actions/workflows/build.yml/runs` +
      `?event=pull_request&head_sha=${commit}&per_page=100`
    );
  }

  async getCommitChecks(commit: string) {
    if (!/^[a-f0-9]{40}$/.test(commit)) {
      throw new Error("Invalid check revision");
    }

    return this.readApi<{
      total_count: number;
      check_runs: {
        id: number;
        name: string;
        status: string;
        conclusion: string | null;
        head_sha: string;
        app: { slug: string; id: number };
        details_url: string;
        completed_at: string | null;
      }[];
    }>(
      `repos/${this.repository}/commits/${commit}/check-runs` +
      "?filter=latest&per_page=100"
    );
  }

  async getRepository(): Promise<RepositoryInfo> {
    const repo = await this.request<RepositoryInfo>([
      "repo",
      "view",
      "--json",
      "nameWithOwner,defaultBranchRef,viewerPermission"
    ]);

    if (
      repo.nameWithOwner.toLowerCase() !==
      this.repository.toLowerCase()
    ) {
      throw new Error("Repository identity mismatch");
    }

    return repo;
  }

  async getPullRequest(
    number: number
  ): Promise<PullRequestInfo> {
    if (!Number.isSafeInteger(number) || number < 1) {
      throw new Error("Invalid pull request number");
    }

    return this.request<PullRequestInfo>([
      "pr",
      "view",
      String(number),
      "--json",
      "number,url,state,isDraft,headRefName,headRefOid,baseRefName,isCrossRepository"
    ]);
  }
}

export interface GitHubRepositorySummary {
  nameWithOwner: string;
  description: string;
  isPrivate: boolean;
  defaultBranch: string | null;
  viewerPermission: string;
}

export async function listGitHubRepositories(
  execute: CommandExecutor = defaultExecute,
  workspace: string = process.cwd()
): Promise<GitHubRepositorySummary[]> {
  const env: NodeJS.ProcessEnv = {
    PATH: "/usr/bin:/bin",
    GH_PROMPT_DISABLED: "1",
    GH_HOST: "github.com",
    GH_NO_UPDATE_NOTIFIER: "1",
    GH_NO_EXTENSION_UPDATE_NOTIFIER: "1"
  };

  for (const key of [
    "HOME", "USER", "LANG", "LC_ALL"
  ]) {
    if (process.env[key] !== undefined) {
      env[key] = process.env[key];
    }
  }

  const result = await execute(
    "/usr/bin/gh",
    [
      "repo",
      "list",
      "--limit",
      "100",
      "--json",
      "nameWithOwner,description,isPrivate,defaultBranchRef,viewerPermission"
    ],
    {
      cwd: workspace,
      env,
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: 4 * 1024 * 1024
    }
  );

  const parsed: unknown = JSON.parse(result.stdout);

  if (!Array.isArray(parsed)) {
    throw new Error("Invalid GitHub repository response");
  }

  return parsed.map((item: unknown) => {
    if (
      typeof item !== "object" ||
      item === null
    ) {
      throw new Error("Invalid GitHub repository entry");
    }

    const repo = item as {
      nameWithOwner?: unknown;
      description?: unknown;
      isPrivate?: unknown;
      defaultBranchRef?: {
        name?: unknown;
      } | null;
      viewerPermission?: unknown;
    };

    if (
      typeof repo.nameWithOwner !== "string" ||
      !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/
        .test(repo.nameWithOwner) ||
      typeof repo.isPrivate !== "boolean" ||
      typeof repo.viewerPermission !== "string" ||
      (
        repo.description !== null &&
        repo.description !== undefined &&
        typeof repo.description !== "string"
      ) ||
      (
        repo.defaultBranchRef !== null &&
        repo.defaultBranchRef !== undefined &&
        (
          typeof repo.defaultBranchRef !== "object" ||
          typeof repo.defaultBranchRef.name !== "string"
        )
      )
    ) {
      throw new Error("Invalid GitHub repository entry");
    }

    return {
      nameWithOwner: repo.nameWithOwner,
      description:
        typeof repo.description === "string"
          ? repo.description
          : "",
      isPrivate: repo.isPrivate,
      defaultBranch:
        typeof repo.defaultBranchRef?.name === "string"
          ? repo.defaultBranchRef.name
          : null,
      viewerPermission: repo.viewerPermission
    };
  });
}
