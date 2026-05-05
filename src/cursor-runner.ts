import { Agent } from "@cursor/sdk";
import { HealOptions, HealResult } from "./types.js";
import { buildHealingPrompt } from "./prompt.js";

export async function runHealingAgent(options: HealOptions): Promise<HealResult> {
  const agent = await Agent.create({
    apiKey: options.apiKey,
    model: { id: options.model },
    ...(options.runtime === "local"
      ? { local: { cwd: options.cwd } }
      : {
          cloud: {
            repos: [
              {
                url: required(options.repoUrl, "repoUrl is required for cloud runtime"),
                startingRef: options.startingRef,
              },
            ],
            autoCreatePR: options.autoCreatePR,
            envVars: process.env.GITHUB_TOKEN ? { GITHUB_TOKEN: process.env.GITHUB_TOKEN } : undefined,
          },
        }),
  });

  try {
    const sendOptions = options.runtime === "local" ? { local: { force: false } } : undefined;
    const run = await agent.send(buildHealingPrompt(options.failureContext, options.dryRun), sendOptions);

    for await (const event of run.stream()) {
      renderEvent(event);
    }

    const result = await run.wait();
    return {
      status: result.status,
      result: result.result,
      agentId: agent.agentId,
      runId: run.id,
      prUrls: result.git?.branches.map((branch) => branch.prUrl).filter((url): url is string => Boolean(url)) ?? [],
    };
  } finally {
    agent.close();
  }
}

function renderEvent(event: any): void {
  switch (event.type) {
    case "assistant":
      for (const block of event.message?.content ?? []) {
        if (block.type === "text") process.stdout.write(block.text);
      }
      break;
    case "thinking":
      if (event.text) process.stderr.write(event.text);
      break;
    case "tool_call":
      process.stderr.write(`\n[tool] ${event.name}: ${event.status}\n`);
      break;
    case "status":
      process.stderr.write(`\n[status] ${event.status}${event.message ? `: ${event.message}` : ""}\n`);
      break;
    case "task":
      if (event.text) process.stderr.write(`\n[task] ${event.text}\n`);
      break;
  }
}

function required<T>(value: T | undefined, message: string): T {
  if (value === undefined || value === null || value === "") {
    throw new Error(message);
  }
  return value;
}
