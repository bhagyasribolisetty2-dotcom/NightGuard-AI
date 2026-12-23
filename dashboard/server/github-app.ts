import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createSign } from "node:crypto";

export interface GitHubAppConfig {
  appId: string;
  clientId: string;
  clientSecret: string;
  privateKeyPath: string;
  callbackUrl: string;
}

function loadAppEnvironment(): void {
  const envPath =
    process.env.GITHUB_APP_ENV_PATH ||
    path.join(os.homedir(), ".config", "nightguard", "github-app.env");

  if (!fs.existsSync(envPath)) {
    throw new Error("GitHub App environment file was not found.");
  }

  const contents = fs.readFileSync(envPath, "utf8");

  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;

    const [, key, value] = match;
    if (!process.env[key]) {
      process.env[key] = value.trim().replace(/^["']|["']$/g, "");
    }
  }
}

export function getGitHubAppConfig(): GitHubAppConfig {
  loadAppEnvironment();

  const {
    GITHUB_APP_ID,
    GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET,
    GITHUB_PRIVATE_KEY_PATH,
    GITHUB_CALLBACK_URL
  } = process.env;

  if (
    !GITHUB_APP_ID ||
    !GITHUB_CLIENT_ID ||
    !GITHUB_CLIENT_SECRET ||
    !GITHUB_PRIVATE_KEY_PATH ||
    !GITHUB_CALLBACK_URL
  ) {
    throw new Error("GitHub App configuration is incomplete.");
  }

  if (!fs.existsSync(GITHUB_PRIVATE_KEY_PATH)) {
    throw new Error("GitHub App private key file was not found.");
  }

  return {
    appId: GITHUB_APP_ID,
    clientId: GITHUB_CLIENT_ID,
    clientSecret: GITHUB_CLIENT_SECRET,
    privateKeyPath: GITHUB_PRIVATE_KEY_PATH,
    callbackUrl: GITHUB_CALLBACK_URL
  };
}

export function createGitHubAppJwt(): string {
  const config = getGitHubAppConfig();
  const privateKey = fs.readFileSync(config.privateKeyPath, "utf8");

  const now = Math.floor(Date.now() / 1000);

  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT" })
  ).toString("base64url");

  const payload = Buffer.from(
    JSON.stringify({
      iat: now - 60,
      exp: now + 540,
      iss: config.appId
    })
  ).toString("base64url");

  const unsignedToken = `${header}.${payload}`;

  const signer = createSign("RSA-SHA256");
  signer.update(unsignedToken);
  signer.end();

  const signature = signer.sign(privateKey).toString("base64url");

  return `${unsignedToken}.${signature}`;
}

async function githubRequest<T>(
  endpoint: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`https://api.github.com${endpoint}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers
    }
  });

  if (!response.ok) {
    throw new Error(`GitHub API request failed (${response.status}).`);
  }

  return response.json() as Promise<T>;
}

export async function exchangeGitHubCode(code: string): Promise<string> {
  const config = getGitHubAppConfig();

  const response = await fetch(
    "https://github.com/login/oauth/access_token",
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code
      })
    }
  );

  if (!response.ok) {
    throw new Error("GitHub authorization code exchange failed.");
  }

  const result = await response.json() as {
    access_token?: string;
    error?: string;
  };

  if (!result.access_token) {
    throw new Error("GitHub did not return an authorization token.");
  }

  return result.access_token;
}

export async function getGitHubUser(accessToken: string): Promise<{
  id: number;
  login: string;
}> {
  return githubRequest("/user", accessToken);
}

export async function findAccountInstallation(
  accountLogin: string
): Promise<number> {
  const jwt = createGitHubAppJwt();

  const installations = await githubRequest<Array<{
    id: number;
    account: { login: string } | null;
  }>>("/app/installations?per_page=100", jwt);

  const installation = installations.find(
    item =>
      item.account?.login.toLowerCase() === accountLogin.toLowerCase()
  );

  if (!installation) {
    throw new Error(
      "NightGuard AI is not installed for this GitHub account."
    );
  }

  return installation.id;
}

export async function createInstallationToken(
  installationId: number
): Promise<string> {
  const jwt = createGitHubAppJwt();

  const result = await githubRequest<{ token: string }>(
    `/app/installations/${installationId}/access_tokens`,
    jwt,
    {
      method: "POST",
      body: JSON.stringify({})
    }
  );

  return result.token;
}

export interface GitHubRepositoryResult {
  nameWithOwner: string;
  description: string;
  isPrivate: boolean;
  defaultBranch: string | null;
  viewerPermission: string;
}

export async function listInstallationRepositories(
  installationId: number
): Promise<GitHubRepositoryResult[]> {
  const token = await createInstallationToken(installationId);
  const repositories: GitHubRepositoryResult[] = [];

  for (let page = 1; page <= 10; page++) {
    const result = await githubRequest<{
      repositories: Array<{
        full_name: string;
        description: string | null;
        private: boolean;
        default_branch: string | null;
        permissions?: {
          admin?: boolean;
          maintain?: boolean;
          push?: boolean;
          triage?: boolean;
          pull?: boolean;
        };
      }>;
    }>(
      `/installation/repositories?per_page=100&page=${page}`,
      token
    );

    for (const repo of result.repositories) {
      const permissions = repo.permissions || {};

      const viewerPermission = permissions.admin
        ? "ADMIN"
        : permissions.maintain
          ? "MAINTAIN"
          : permissions.push
            ? "WRITE"
            : permissions.triage
              ? "TRIAGE"
              : permissions.pull
                ? "READ"
                : "NONE";

      repositories.push({
        nameWithOwner: repo.full_name,
        description: repo.description || "",
        isPrivate: repo.private,
        defaultBranch: repo.default_branch,
        viewerPermission
      });
    }

    if (result.repositories.length < 100) break;
  }

  return repositories;
}
export async function verifyInstallationContentsAccess(
  installationId: number,
  owner: string,
  repo: string,
  projectFolder: string,
  branch: string
): Promise<{ accessible: boolean; path: string; type: string }> {
  const token = await createInstallationToken(installationId);

  const encodedPath = projectFolder
    .split("/")
    .map(encodeURIComponent)
    .join("/");

  const query = new URLSearchParams({ ref: branch });

  const result = await githubRequest<
    | { type: string; path: string }
    | Array<{ type: string; path: string }>
  >(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?${query.toString()}`,
    token
  );

  if (Array.isArray(result)) {
    return {
      accessible: true,
      path: projectFolder,
      type: "directory"
    };
  }

  return {
    accessible: result.type === "dir",
    path: result.path,
    type: result.type
  };
}