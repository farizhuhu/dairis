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

## Real Model And Free-Text Mode (Optional)

The scripted run uses the **Mock provider**: no key, no network, identical every time, and it works with Wi-Fi off. Keep it that way for the main demo. Turn on a real model only to show free-text mode, where the judge types any reply and the model plays the customer.

To use Claude on the demo laptop, put this in `.env` (never commit it), then restart `pnpm dev`:

```
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=<your key>
FREE_TEXT_MODE=true
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_PROVIDER` | `mock` | `mock`, `anthropic` or `openai`. A real provider with no key falls back to mock; `GET /v1/meta` then shows `aiProviderReady: false` and a note. |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | empty | Stay in `.env` and the API process. Never logged, never sent to the browser or the simulator. |
| `ANTHROPIC_MODEL` / `ANTHROPIC_REFERENCE_MODEL` | `claude-haiku-5-5` / `claude-sonnet-5-5` | Main model, and the stronger model a low-confidence answer escalates to. |
| `OPENAI_MODEL` / `OPENAI_REFERENCE_MODEL` | `gpt-4o-mini` / `gpt-4o` | Same for OpenAI. |
| `ANTHROPIC_BASE_URL` / `OPENAI_BASE_URL` | the vendors' URLs | Override for tests or a proxy. |
| `AI_TIMEOUT_MS` | `20000` | Per-request timeout. A timeout or an invalid answer is low confidence, so the task escalates, then goes to human review. |
| `FREE_TEXT_MODE` | `false` | `true`: typed replies are checked as written, and the simulator asks the API for the customer's words (`POST /v1/simulator/customer-turn`). |
| `USD_TO_MYR` | `4.40` | Cost meter rate. **This is an assumption, not a quote**: change it to the rate you want to show. |

Cost: each call is metered from the tokens the provider reports, at USD per million tokens (Claude Haiku 5.5 $0.10 in / $0.50 out, Claude Sonnet 5.5 $2 in / $10 out; GPT-4o mini $0.15 / $0.60 and GPT-4o $2.50 / $10 are list prices to re-check), times `USD_TO_MYR`. Every call writes `ai_usage` and `audit_events`, so Quality and ROI spend rises with real calls. A model named in `.env` that is not in the table is priced at $2 / $10 per million.

Free text also works on the Mock provider: it blocks unconfirmed promises and unprofessional language (insults, blame, dismissive replies, slang) and offers a generic professional rewrite, and the customer says the scripted line.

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

The acceptance suite (`pnpm e2e`) and the backup video (`pnpm e2e:video`) write to `test-results/e2e`; the video is saved as `test-results/e2e/backup-video/airis-with-daisy-demo-backup.webm`. Set `E2E_OUT_DIR` to use a different folder.
