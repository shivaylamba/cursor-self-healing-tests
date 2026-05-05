import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { flagString, ParsedArgs } from "../args.js";
import { runHealingAgent } from "../cursor-runner.js";
import { FailureContext, HealOptions } from "../types.js";

export async function serverCommand(args: ParsedArgs): Promise<void> {
  const port = Number(flagString(args.flags, "port", process.env.PORT) ?? 8787);
  const apiKey = required(flagString(args.flags, "api-key", process.env.CURSOR_API_KEY), "CURSOR_API_KEY is required");
  const model = flagString(args.flags, "model", process.env.CURSOR_MODEL) ?? "composer-2";
  const webhookSecret = flagString(args.flags, "webhook-secret", process.env.WEBHOOK_SECRET);

  const server = createServer(async (request, response) => {
    try {
      if (request.method !== "POST" || request.url !== "/github/webhook") {
        sendJson(response, 404, { error: "not_found" });
        return;
      }

      const body = await readBody(request);
      if (webhookSecret && !verifyGitHubSignature(body, request.headers["x-hub-signature-256"], webhookSecret)) {
        sendJson(response, 401, { error: "invalid_signature" });
        return;
      }

      const eventName = String(request.headers["x-github-event"] ?? "unknown");
      const payload = JSON.parse(body) as any;
      const context = githubPayloadToFailureContext(eventName, payload);

      if (!context) {
        sendJson(response, 202, { status: "ignored", eventName });
        return;
      }

      const options: HealOptions = {
        apiKey,
        model,
        runtime: "cloud",
        cwd: process.cwd(),
        repoUrl: required(context.repoUrl, "repo URL missing from GitHub payload"),
        startingRef: context.branch ?? context.baseBranch,
        autoCreatePR: true,
        dryRun: false,
        failureContext: context,
      };

      runHealingAgent(options).catch((error) => {
        console.error("Cursor healing agent failed", error);
      });

      sendJson(response, 202, {
        status: "started",
        repository: context.repository,
        runUrl: context.runUrl,
      });
    } catch (error) {
      sendJson(response, 500, { error: error instanceof Error ? error.message : "unknown_error" });
    }
  });

  server.listen(port, () => {
    console.log(`Cursor self-healing webhook server listening on http://localhost:${port}`);
  });
}

function githubPayloadToFailureContext(eventName: string, payload: any): FailureContext | undefined {
  if (eventName === "workflow_run" && payload.workflow_run?.conclusion !== "failure") return undefined;
  if (eventName === "check_suite" && payload.check_suite?.conclusion !== "failure") return undefined;

  const repo = payload.repository;
  const workflowRun = payload.workflow_run;
  const checkSuite = payload.check_suite;
  const branch = workflowRun?.head_branch ?? checkSuite?.head_branch ?? payload.ref;
  const sha = workflowRun?.head_sha ?? checkSuite?.head_sha ?? payload.after;

  return {
    provider: "webhook",
    repository: repo?.full_name,
    repoUrl: repo?.html_url,
    branch,
    commitSha: sha,
    runId: workflowRun?.id ? String(workflowRun.id) : checkSuite?.id ? String(checkSuite.id) : undefined,
    runUrl: workflowRun?.html_url ?? checkSuite?.url,
    jobName: workflowRun?.name ?? checkSuite?.app?.name,
    failedTests: [],
    reportPaths: [],
    logExcerpt: `GitHub ${eventName} reported a failing run. Inspect the repository and GitHub run/check context for details.`,
  };
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function verifyGitHubSignature(body: string, header: string | string[] | undefined, secret: string): boolean {
  if (typeof header !== "string" || !header.startsWith("sha256=")) return false;

  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const actual = Buffer.from(header);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(payload));
}

function required(value: string | undefined, message: string): string {
  if (!value) throw new Error(message);
  return value;
}
