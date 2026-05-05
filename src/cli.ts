#!/usr/bin/env node
import { parseArgs } from "./args.js";

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  switch (args.command) {
    case "heal": {
      const { healCommand } = await import("./commands/heal.js");
      await healCommand(args);
      break;
    }
    case "server": {
      const { serverCommand } = await import("./commands/server.js");
      await serverCommand(args);
      break;
    }
    case "help":
    case undefined:
      printHelp();
      break;
    default:
      throw new Error(`Unknown command: ${args.command}`);
  }
}

function printHelp(): void {
  console.log(`cursor-heal-tests

Commands:
  heal      Run a Cursor SDK agent against a failing test context
  server    Start a GitHub webhook server that launches cloud healing agents

Examples:
  cursor-heal-tests heal --log-file .cursor-healer/test.log --report playwright-report --test-command "npm test"
  cursor-heal-tests heal --runtime cloud --repo-url https://github.com/acme/app --starting-ref main --auto-create-pr
  cursor-heal-tests server --port 8787

Required:
  CURSOR_API_KEY must be set, or pass --api-key.
`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
