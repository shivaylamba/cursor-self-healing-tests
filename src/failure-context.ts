import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { FailureContext } from "./types.js";
import { pathExists, readJsonIfExists, readTextIfExists, resolveFrom, writeJson } from "./fs.js";

const execFileAsync = promisify(execFile);
const MAX_LOG_CHARS = 12_000;

export interface BuildFailureContextOptions {
  cwd: string;
  failureFile?: string;
  logFile?: string;
  reportPaths: string[];
  testCommand?: string;
  provider?: FailureContext["provider"];
}

export async function buildFailureContext(options: BuildFailureContextOptions): Promise<FailureContext> {
  const loaded = options.failureFile
    ? await readJsonIfExists<Partial<FailureContext>>(resolveFrom(options.cwd, options.failureFile))
    : undefined;

  const logExcerpt = await readLogExcerpt(options.cwd, options.logFile);
  const git = await readGitContext(options.cwd);
  const github = readGitHubEnvironment();

  const context: FailureContext = {
    provider: loaded?.provider ?? options.provider ?? "github-actions",
    repository: loaded?.repository ?? github.repository,
    repoUrl: loaded?.repoUrl ?? github.repoUrl ?? git.remoteUrl,
    branch: loaded?.branch ?? github.branch ?? git.branch,
    baseBranch: loaded?.baseBranch ?? github.baseBranch,
    commitSha: loaded?.commitSha ?? github.sha ?? git.sha,
    runId: loaded?.runId ?? github.runId,
    runUrl: loaded?.runUrl ?? github.runUrl,
    jobName: loaded?.jobName ?? github.jobName,
    failedTests: loaded?.failedTests ?? inferFailedTests(logExcerpt),
    testCommand: loaded?.testCommand ?? options.testCommand,
    reportPaths: unique([...(loaded?.reportPaths ?? []), ...options.reportPaths]),
    logExcerpt: loaded?.logExcerpt ?? logExcerpt,
    rawEventPath: loaded?.rawEventPath ?? process.env.GITHUB_EVENT_PATH,
  };

  await writeJson(join(options.cwd, ".cursor-healer", "failure-context.json"), context);
  return context;
}

async function readLogExcerpt(cwd: string, logFile?: string): Promise<string | undefined> {
  if (!logFile) return undefined;

  const fullPath = resolveFrom(cwd, logFile);
  if (!(await pathExists(fullPath))) return undefined;

  const text = await readTextIfExists(fullPath);
  if (!text) return undefined;
  return text.length > MAX_LOG_CHARS ? text.slice(-MAX_LOG_CHARS) : text;
}

function inferFailedTests(logExcerpt?: string): string[] {
  if (!logExcerpt) return [];

  const names = new Set<string>();
  const patterns = [
    /^\s*(?:FAIL|FAILED)\s+(.+)$/gim,
    /^\s*✘\s+\d+\s+(.+)$/gim,
    /^\s*×\s+(.+)$/gim,
    /^\s*not ok\s+\d+\s+(.+)$/gim,
  ];

  for (const pattern of patterns) {
    for (const match of logExcerpt.matchAll(pattern)) {
      if (match[1]) names.add(match[1].trim());
    }
  }

  return [...names].slice(0, 20);
}

async function readGitContext(cwd: string): Promise<{
  branch?: string;
  sha?: string;
  remoteUrl?: string;
}> {
  const runGit = async (args: string[]) => {
    try {
      const { stdout } = await execFileAsync("git", args, { cwd });
      return stdout.trim() || undefined;
    } catch {
      return undefined;
    }
  };

  return {
    branch: await runGit(["rev-parse", "--abbrev-ref", "HEAD"]),
    sha: await runGit(["rev-parse", "HEAD"]),
    remoteUrl: await runGit(["config", "--get", "remote.origin.url"]),
  };
}

function readGitHubEnvironment(): {
  repository?: string;
  repoUrl?: string;
  branch?: string;
  baseBranch?: string;
  sha?: string;
  runId?: string;
  runUrl?: string;
  jobName?: string;
} {
  const repository = process.env.GITHUB_REPOSITORY;
  const serverUrl = process.env.GITHUB_SERVER_URL ?? "https://github.com";
  const runId = process.env.GITHUB_RUN_ID;

  return {
    repository,
    repoUrl: repository ? `${serverUrl}/${repository}` : undefined,
    branch: process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME,
    baseBranch: process.env.GITHUB_BASE_REF,
    sha: process.env.GITHUB_SHA,
    runId,
    runUrl: repository && runId ? `${serverUrl}/${repository}/actions/runs/${runId}` : undefined,
    jobName: process.env.GITHUB_JOB,
  };
}

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}
