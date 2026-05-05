# Cursor Self-Healing Tests

Self-healing GitHub test failures using the Cursor TypeScript SDK instead of GitHub Copilot SDK.

The core flow is deliberately conservative:

1. GitHub Actions runs the normal test suite.
2. If tests fail, the workflow saves logs and invokes this CLI.
3. The CLI creates a Cursor SDK agent with local repo access.
4. Cursor inspects logs, test reports, tests, and app code, then applies a minimal fix.
5. GitHub Actions creates a normal pull request for human review.

This keeps AI reasoning inside Cursor while git and PR publishing remain deterministic.

## Setup

```bash
npm install
cp .env.example .env
```

Set `CURSOR_API_KEY` from Cursor Dashboard -> Integrations.

## Local Usage

```bash
npm run heal -- \
  --log-file .cursor-test.log \
  --report test-results,playwright-report \
  --test-command "npm test"
```

Useful flags:

- `--dry-run`: analyze without editing files.
- `--model composer-2`: choose a Cursor model.
- `--failure-file path/to/context.json`: provide structured failure context.
- `--runtime cloud --repo-url https://github.com/org/repo --starting-ref main --auto-create-pr`: run in Cursor Cloud.

The CLI writes:

- `.cursor-healer/failure-context.json`
- `.cursor-healer/result.json`

## GitHub Actions

Copy [`examples/github-actions/self-healing-tests.yml`](examples/github-actions/self-healing-tests.yml) into a target repository as `.github/workflows/self-healing-tests.yml`.

Add a repository secret:

```bash
gh secret set CURSOR_API_KEY --body "$CURSOR_API_KEY"
```

In the target repository's GitHub Actions settings, set workflow permissions to **Read and write permissions** and enable **Allow GitHub Actions to create and approve pull requests**.

The example uses `peter-evans/create-pull-request` for the deterministic PR creation step. Cursor is instructed not to create branches, commit, push, or call GitHub APIs in the local workflow.

## Webhook Mode

For a service-style setup:

```bash
npm run server -- --port 8787
```

Expose `POST /github/webhook` to GitHub webhooks and set `WEBHOOK_SECRET`. The server listens for failed `workflow_run` or `check_suite` events and launches a Cursor Cloud agent with `autoCreatePR`.

## Notes

- The Cursor SDK is in public beta. This project pins `@cursor/sdk`; upgrade intentionally after checking the current docs.
- The agent should never auto-merge. Treat generated pull requests like any other code review.
- Start with `--dry-run` on a small repository to tune the prompt and reporting paths.
