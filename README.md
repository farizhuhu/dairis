# dairis

Airis inside Daisy, running on one laptop for APICTA judges. Simulated data only: every customer is fictional, and nothing connects to live Daisy, WhatsApp or ticketing.

## Start

```bash
pnpm install
cp .env.example .env
docker compose up -d     # Mailpit for Caira survey email (UI at http://localhost:8025)
pnpm db:reset            # rebuild the demo database from packages/scenarios
pnpm dev                 # web :5173 · api :4000 · simulator :4100
```

Open http://localhost:5173.

## Where Things Are

| Path | What |
| --- | --- |
| `docs/BUILD_PLAN.md` | The build plan, phase status and acceptance tests |
| `docs/reference/` | The four canvas mock-up screens the web app must match |
| `CLAUDE.md` | Rules for Claude Code in this repo |
| `packages/scenarios/data/` | Chat, survey, quality and metrics scripts (YAML) |
| `packages/contracts/` | API requests, responses and events (zod) |
| `packages/db/` | Schema, seed and reset |
| `tools/extract-scenarios.mjs` | Rebuilds the scenario YAML from the reference screens after a canvas change |
| `apps/api`, `apps/web`, `apps/simulator` | The three processes |

## Status

Phases 0 and 1 are done: the workspace, the three processes, the scenarios, the contract skeleton and the seeded database. Phases 2 to 8 are next; see `docs/BUILD_PLAN.md`.

## Checks

```bash
pnpm typecheck
pnpm test
```
