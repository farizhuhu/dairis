# Realistic Customer Reply Times

Asked for by the demo owner on 8 Dec 2026: simulated customers answer 1 to 4 seconds after the agent sends, which looks fake. A real customer reads the message, then types an answer on their phone. The simulator should take about that long. Only `apps/simulator` changes; the API and the web are untouched.

WhatsApp does not show a business that the customer is typing, so there is no typing indicator.

## 1. Reply time

- A pure function `replyDelayMs(pace, agentText, replyText, rand)` in `apps/simulator/src/simulator.ts` works out the wait before a customer's reply:
  - **Effort** in seconds: reading the last agent or Airis message at 4 words a second, plus typing the reply's first line at 3 characters a second.
  - `f = 0.7 × min(1, effort ÷ 20) + 0.3 × rand` (rand from 0 to 1), so longer messages take longer, with some natural spread.
  - Wait = `(min + (max − min) × f) × PACE_SCALE[pace]`, where min and max are the **normal** customer's range.
- The normal range defaults to **5 to 10 seconds**.
- `PACE_SCALE` becomes `{ fast: 0.4, normal: 1, slow: 2 }`, so:
  - fast customers take 2 to 4 s;
  - normal customers take 5 to 10 s;
  - slow customers take 10 to 20 s.
  The ranges stay apart, also when rounded up to whole seconds, so the inbox's fastest-first order still holds.
- `scheduleReply` uses it. When the reply text is not known in advance (free text, inquiry and Articulator replies), use the effort of the agent message alone.
- Lines of one reply (for example the three identity-check answers) come one at a time, each after its own typing time: 3 characters a second, clamped to 1.5 to 4 s, times the pace. They no longer come 0.4 s apart. Tests may shorten this with the env (see 2).

## 2. Settings (env)

- Rename the env to whole seconds, so an old `.env` line can't keep the old fast times:
  - `SIM_REPLY_MIN_SECONDS` (default 5) replaces `SIM_REPLY_MIN_MS`;
  - `SIM_REPLY_MAX_SECONDS` (default 10) replaces `SIM_REPLY_MAX_MS`;
  - `SIM_LINE_GAP_SECONDS` (default: the typing time from section 1) overrides the gap between lines.
  The old `_MS` names are no longer read.
- Decimals are allowed, for example 0.3. Every e2e stack and `playwright.config.ts` move to the new names with today's quick values (0.3 to 0.6 s, gap 0.4 s), so test runs stay as fast as now.
- In record mode (`RECORD`), the backup video uses the realistic defaults.
- Update `.env.example` and the README timing table.

## 3. Tests

- `apps/simulator/src/pace.test.ts`, updated:
  - The three ranges stay apart, also when rounded up to whole seconds.
  - A normal reply is between 5 and 10 s for any rand.
  - Fast is under 4.01 s and slow is at least 10 s.
  - With the same rand, a long agent message and reply take longer than a short one.
  - The line gap stays between 1.5 and 4 s times the pace.
  - `timingsFromEnv` reads the new names, ignores the old `_MS` names and accepts decimals.
- `pnpm typecheck` shows 0 errors, `pnpm test` passes, and e2e specs 01, 06, 08, 12 and 15 still pass.
- Check `tests/video/` for waits that a slow customer's 20 s would now break, and raise them.
