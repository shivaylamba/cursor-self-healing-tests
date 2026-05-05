import { flagBoolean, flagString, ParsedArgs } from "../args.js";
import { buildFailureContext } from "../failure-context.js";
import { runHealingAgent } from "../cursor-runner.js";
import { HealOptions, RuntimeMode } from "../types.js";
import { writeJson } from "../fs.js";
import { mkdir, writeFile } from "node:fs/promises";

export async function healCommand(args: ParsedArgs): Promise<void> {
  const cwd = process.cwd();
  const runtime = (flagString(args.flags, "runtime", "local") ?? "local") as RuntimeMode;
  const reportPaths = readListFlag(args.flags["report"]);
  const testCommand = flagString(args.flags, "test-command", process.env.TEST_COMMAND);

  const failureContext = await buildFailureContext({
    cwd,
    failureFile: flagString(args.flags, "failure-file"),
    logFile: flagString(args.flags, "log-file"),
    reportPaths,
    testCommand,
  });

  const options: HealOptions = {
    apiKey: required(flagString(args.flags, "api-key", process.env.CURSOR_API_KEY), "CURSOR_API_KEY is required"),
    model: flagString(args.flags, "model", process.env.CURSOR_MODEL) ?? "composer-2",
    runtime,
    cwd,
    repoUrl: flagString(args.flags, "repo-url", failureContext.repoUrl),
    startingRef: flagString(args.flags, "starting-ref", failureContext.branch),
    autoCreatePR: flagBoolean(args.flags, "auto-create-pr", runtime === "cloud"),
    dryRun: flagBoolean(args.flags, "dry-run", false),
    testCommand,
    failureContext,
  };

  const result = await runHealingAgent(options);
  await writeJson(".cursor-healer/result.json", result);
  await writeResultMarkdown(".cursor-healer/result.md", result);

  console.log("\n\nCursor self-healing run complete");
  console.log(`Agent: ${result.agentId}`);
  console.log(`Run: ${result.runId}`);
  console.log(`Status: ${result.status}`);
  for (const prUrl of result.prUrls) console.log(`PR: ${prUrl}`);

  if (result.status !== "finished") {
    process.exitCode = 1;
  }
}

async function writeResultMarkdown(path: string, result: Awaited<ReturnType<typeof runHealingAgent>>): Promise<void> {
  await mkdir(".cursor-healer", { recursive: true });
  const prLines = result.prUrls.length > 0 ? result.prUrls.map((url) => `- ${url}`).join("\n") : "- Created by workflow step after this run";
  const body = `## Cursor self-healing test repair

**Status:** ${result.status}

**Agent:** ${result.agentId}

**Run:** ${result.runId}

### Cursor result

${result.result ?? "No final result text was returned."}

### Pull requests

${prLines}
`;

  await writeFile(path, body, "utf8");
}

function readListFlag(value: string | boolean | undefined): string[] {
  if (!value) return [];
  if (value === true) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function required(value: string | undefined, message: string): string {
  if (!value) throw new Error(message);
  return value;
}
