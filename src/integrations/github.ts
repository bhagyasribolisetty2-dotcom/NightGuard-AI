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
      "number,url,state,isDraft,headRefName,headRefOid,baseRefName"
    ]);
  }
}
