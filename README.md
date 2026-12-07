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

## Optional Settings

Set these in `.env`; the defaults are in `.env.example`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `AIRIS_AUTO_DELAY_MS` | `800` | Pause before Airis posts its automatic reply. |
| `SIM_REPLY_MIN_MS` | `1500` | Shortest delay before a simulated customer replies. |
| `SIM_REPLY_MAX_MS` | `3500` | Longest delay before a simulated customer replies. |
| `SMTP_HOST` / `SMTP_PORT` | `localhost` / `1025` | Mailpit SMTP, where Caira sends survey email and the simulator sends replies. An empty `SMTP_HOST` switches sending off. |
| `MAILPIT_API` | `http://localhost:8025` | Mailpit REST address the API reads survey replies from (and the simulator reads survey email from). |
| `SURVEY_FROM` | `caira-survey@kirana.demo` | Address surveys are sent from and replies come back to. |
| `SIM_SURVEY_REPLY_MS` | `8000` | How long a late survey reply (Nadia's) waits before it arrives in Mailpit. |
| `API_URL` | `http://127.0.0.1:4000` | Airis API address the simulator posts to. |

## Where Things Are

| Path | What |
| --- | --- |
| `docs/BUILD_PLAN.md` | The build plan, phase status and acceptance tests |
| `docs/reference/` | The four canvas mock-up screens the web app must match |
| `CLAUDE.md` | Rules for Claude Code in this repo |
| `packages/scenarios/data/` | Chat, survey, quality and metrics scripts (YAML) |
| `packages/contracts/` | API requests, responses and events (zod) |
| `packages/db/` | Schema, seed and reset |
| `packages/mail/` | SMTP sender and the Mailpit REST client shared by the API and the simulator |
| `tests/support/fake-mailpit.ts` | A fake Mailpit (SMTP plus REST) for tests; no Docker needed |
| `tools/extract-scenarios.mjs` | Rebuilds the scenario YAML from the reference screens after a canvas change |
| `apps/api`, `apps/web`, `apps/simulator` | The three processes |

## Status

Phases 0 and 1 are done: the workspace, the three processes, the scenarios, the contract skeleton and the seeded database. Phases 2 to 8 are next; see `docs/BUILD_PLAN.md`.

## Checks

```bash
pnpm typecheck
pnpm test
```
