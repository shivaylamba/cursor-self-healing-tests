export type RuntimeMode = "local" | "cloud";

export interface FailureContext {
  provider: "github-actions" | "manual" | "webhook";
  repository?: string;
  repoUrl?: string;
  branch?: string;
  baseBranch?: string;
  commitSha?: string;
  runId?: string;
  runUrl?: string;
  jobName?: string;
  failedTests: string[];
  testCommand?: string;
  reportPaths: string[];
  logExcerpt?: string;
  rawEventPath?: string;
}

export interface HealOptions {
  apiKey: string;
  model: string;
  runtime: RuntimeMode;
  cwd: string;
  repoUrl?: string;
  startingRef?: string;
  autoCreatePR: boolean;
  dryRun: boolean;
  testCommand?: string;
  failureContext: FailureContext;
}

export interface HealResult {
  status: "finished" | "error" | "cancelled";
  result?: string;
  agentId: string;
  runId: string;
  prUrls: string[];
}
