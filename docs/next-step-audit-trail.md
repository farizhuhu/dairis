# No Next Step Check and the Chat Audit Trail

Asked for by the demo owner on 8 Dec 2026, so the V04 demo can show all five beats (Observe, Block, Improve, Complete, Audit). From the brief:

- Complete, 100 to 135 s: "Draft incomplete response; AIRIS flags missing next step. Agent retrieves verified information, completes and revalidates. No invented SLA."
- Audit, 135 to 150 s: "Show audit trail (rule/model version, timestamp, decision, actor and outcome where actually available)."

Both features show only what the system really did. The audit trail reads real `audit_events` rows. It never shows a value that is not stored.

## 1. No Next Step (API, rules only)

### Scenario data
- New file `packages/scenarios/data/next-step.yaml` holds the rule and its copy:
  ```yaml
  rule: { id: next_step, version: 1, label: Next Step Rule }
  copy:
    title: No Next Step
    text: "{customer} won’t know what happens next. Say what will happen and when, using verified details only."
    find: Find Verified Details
    add: Add to Reply
    sendAnyway: Send Anyway
    verifiedTitle: Verified in the Case Record
    passed: Next Step Included
  ```
- A scenario step may have `nextStep`. It is validated in `packages/scenarios/src/index.ts`:
  ```yaml
  nextStep:
    mustMention:            # every group must match at least one term (case-insensitive, whole words)
      - [technician, engineer, juruteknik]
      - [tomorrow, esok, "10 am", "10 pagi"]
    demoDraft: The line check shows the signal dipping every evening, so a restart won’t fix it.
    verified:
      label: Technician Visit
      text: Booked for tomorrow, 10 am to 12 pm
      source: Case DEMO-103655
      insert: I’ve booked a technician for tomorrow, 10 am to 12 pm.
  ```
- Add it to:
  - **Mei Ling, step 2.** `demoDraft` plus a space plus `insert` must equal that step's scripted `agentDraft`. A scenario test checks this.
  - **Jason, step 2.** Groups `[tracking]` and `[link, sending, send]`. demoDraft: "Your SIM was dispatched on 3 Dec and is with the courier." Verified: label "Courier Tracking", text "With the courier since 3 Dec · Tracking link ready", source "Case DEMO-103402", insert "I’m sending you the tracking link now." The same equality test applies.
- The scripted drafts, every Articulator version and the Explain Simply text of these steps must pass the rule. A scenario test checks this too.
- No delivery date or time appears that is not already in the scenario. That is the "no invented SLA" rule.

### Rule
- Pure function `nextStepMissing(text, nextStep)` in a new file `apps/api/src/airis/nextStep.ts` returns true when some `mustMention` group has no match.
- It runs only when all of these hold:
  - the setting is on (see "Setting" below);
  - the chat's current step has `nextStep`;
  - the send is not Use Rewrite;
  - the draft is not greeting-only or a waiting note (`judge()`), since reply consolidation handles those.

### Send (`engine.send`)
- Order: send pause → debounce → **next step rule** → model check → the rest as today. The rule runs before the model, so an incomplete draft costs no model call and no `ai_usage` row.
- When the rule flags a draft and the body has no `skipNextStep: true`:
  - nothing is sent and the step does not move;
  - audit `chat.next_step_flagged` with `{ rule: "next_step", ruleVersion: 1, length, step }`;
  - the response is `SendMessageResponse` with `message: null`, `check: { result: "passed" }` left as is, and a new field `nextStep: NextStepFlag | null` (default null).
- `skipNextStep: true` (Send Anyway): the rule is skipped and the send goes on as normal. Audit `chat.next_step_overridden` before the usual rows. The agent stays accountable.

### Draft check and advise
- `POST /v1/chats/{id}/messages/check` and `/messages/advise` both gain `nextStep: NextStepFlag | null`, from the same rule.
  - Advise returns it only when the draft is at least 40 characters, so it does not flash while the agent starts typing.
  - Check always returns it.
- Neither route sends anything. Check keeps its one audit row and adds `nextStep: true|false` to that row's payload.

### Verified details
- `POST /v1/chats/{id}/next-step/details` returns `NextStepDetails { label, text, source, insert }` from the scenario.
  - It is 404 when the current step has no `nextStep`.
  - It writes audit `chat.next_step_details_retrieved` with `{ source, ruleVersion }`. The details are simulated case data, not masked fields, so this is not a reveal.

### Live mode (Sutera Pay)
- Every Live persona carries a `nextStep` block in `live-ewallet.yaml`, in the same shape as a Simulator step, from its own facts and KB articles only (`source` is "Sutera Pay policy KB-SP-nn"). `liveScenario` puts it on step 0 and step 1; a verified Live chat is on step 1.
- **Verified only, until given.** The check runs in a Live chat only after Verify Identity has passed, and only until a sent reply has covered the next step. That is kept as `nextStepGiven` in the chat state and audited `chat.next_step_given`. A reply sent with Send Anyway never sets it, so the check keeps going. Before verification, and after it is given, there is no flag, the Draft Check row carries no `nextStep` field, and `nextStepDemoDraft` is null. A Simulator chat is always checked, as before.
- Find Verified Details, Add to Reply, Send Anyway and their audit rows (`chat.next_step_details_retrieved`, `chat.next_step_flagged`, `chat.next_step_overridden`) work as in the Simulator.
- `liveIssues` (in `packages/scenarios/src/live.ts`) fails the YAML load when a persona's `insert` misses its own `mustMention`, its `demoDraft` does not miss it, the insert makes a promise the message check would block, or the source cites an article the persona does not have.

### Setting
- `DisplaySettings` (`GET` / `PUT /v1/settings`) gains `nextStepCheck: boolean`.
  - Default true. The env `NEXT_STEP_CHECK=off` makes the default false.
  - A change writes audit `settings.updated` like the other keys.
- All unit tests (`testing.ts`), `playwright.config.ts` and every existing `tests/e2e/*-stack.ts` set `NEXT_STEP_CHECK=off`, so their sends are unchanged. Add it to `.env.example`.

### Contracts (`packages/contracts`, first)
- `NextStepFlag = { title, text, rule: { id, version, label }, canFindDetails: boolean }`. `text` already has the customer's masked first name filled in.
- `NextStepDetails` as above.
- `SendMessage` body gains `skipNextStep?: boolean`.
- `SendMessageResponse.nextStep`, `CheckDraftResponse.nextStep` and the advise response's `nextStep` are each `NextStepFlag.nullable().default(null)`.
- `DisplaySettings.nextStepCheck`.

## 2. No Next Step (web)

- When a send, check or advise returns `nextStep`, an amber panel (pastel `--status-warn-*`, never brand red) sits above the reply box, like Ask Everything in One Message.
  - It is a `role="group"` named **No Next Step**. It shows the text and a small caption with the rule label and version, for example "Next Step Rule v1 · Rules only, no AI cost".
  - Buttons: **Find Verified Details**, and **Send Anyway** (only after a send was stopped).
- **Find Verified Details** calls the details route. A card appears with the title "Verified in the Case Record", the label, the text and the source, and a button **Add to Reply**.
- **Add to Reply** puts `draft + " " + insert` in the composer and focuses it, with the same draft helper Add Questions uses. React does not decide anything here: the next advise or check result clears the panel. When the draft passes, a pastel green pill **Next Step Included** shows for 3 s.
- **Send Anyway** sends with `skipNextStep: true`.
- Presenter menu: **Agent Types an Incomplete Reply (Demo)**. It shows only when the current step has `nextStep` (the panel view gives `nextStepDemoDraft`). It fills the composer with `demoDraft`, as the technical draft item does.

## 3. Chat Audit Trail

### API
- `GET /v1/chats/{id}/audit` returns `ChatAuditTrail { chatId, rows: AuditTrailRow[] }`, newest first, at most 60 rows.
  - It reads `audit_events` where `target` is the chat id.
  - Reading the trail changes nothing and reveals no masked field, so it writes no audit row.
- `AuditTrailRow = { id, at, actor, decision, checkedBy: string | null, outcome, tone: "ok" | "warn" | "stop" | "info" }`.
  - `at` is ISO. The web formats it in the same time zone and format as the thread, so the two always match.
  - `actor`: an agent id becomes "Name (Agent)", `airis` becomes "Airis", `simulator` becomes "Simulator", `admin` becomes "Administrator".
  - `checkedBy`:
    - For rule rows: "{label} v{version}", for example "Next Step Rule v1".
    - For model-checked rows (`chat.message_sent`, `chat.message_blocked`, `chat.draft_checked`): the nearest earlier `ai.call` row for the same chat with task `message_check`, within 5 s. It reads "Message Check · {model} ({provider})". When the check was a cache hit, it reads "Message Check · Cached Result".
    - Otherwise null. Never invent a version.
- Labels live in a new `packages/scenarios/data/audit-trail.yaml`, a map from action to `{ decision, outcome, tone }`. Only listed actions appear. `ai.call` rows are folded into the decision they served, never listed alone. Include at least:

  | Action | Decision | Outcome | Tone |
  |---|---|---|---|
  | `chat.message_sent` | Reply Sent | Delivered to the customer | ok |
  | `chat.message_blocked` | Reply Blocked | Not sent. The customer never saw it | stop |
  | `chat.next_step_flagged` | No Next Step | Not sent. Airis asked for the next step | warn |
  | `chat.next_step_details_retrieved` | Verified Details Retrieved | From {source} | info |
  | `chat.next_step_overridden` | Sent Without Next Step | Agent chose Send Anyway | warn |
  | `chat.draft_checked` | Draft Checked | Passed, or Blocked from `payload.result` | ok or stop |
  | `articulator.draft_flagged` | Hard to Follow | Articulator offered plainer versions | warn |
  | `articulator.version_used` | Plainer Version Used | Sent as offered | ok |
  | `chat.message_held` | Reply Held | Held so quick follow-ups go out as one message | info |
  | `chat.hold_sent` | Held Reply Sent | Delivered as one message | ok |
  | `chat.greeting_warned` | Greeting Only | Not sent. Airis asked for the answer | warn |
  | `chat.field_revealed` | Field Revealed | Shown for 3 seconds | info |
  | `chat.reveal_denied` | Reveal Refused | Identity not verified yet | stop |
  | `airis.verified` | Identity Verified | Customer passed the check | ok |
  | `airis.abuse_detected` | Abuse Detected | Warning sent under policy | warn |
  | `airis.supervisor_alerted` | Supervisor Alerted | Supervisor can join the chat | warn |
  | `chat.closed` | Chat Closed | Closed by the agent | info |

  The builder checks the real action names in the code and adds any other chat action that reads well. No customer text, draft text or payload values other than ids, counts, `source` and `result` go into a row.
- Contracts first: `AuditTrailRow` and `ChatAuditTrail` in `packages/contracts`.

### Web
- The conversation header gets a button **Audit Trail** (outline style). It opens a modal `role="dialog"` named **Audit Trail**, 880 px wide.
- The subtitle reads "Every Airis decision on this chat, newest first."
- The table headers are **Time**, **Decision**, **Checked By**, **Actor** and **Outcome**. Decision shows as a pastel StatusPill in the row's tone (stop uses the existing pastel danger tone, never brand red).
- While the dialog is open, it refetches when an event for this chat arrives. Esc and a close button close it.
- An empty trail shows "No Airis decisions on this chat yet."

## 4. Tests

### Unit
- `apps/api/src/next-step.test.ts`, with `NEXT_STEP_CHECK` on:
  - the rule's groups, case and whole words;
  - Mei Ling's step-2 `demoDraft` is stopped with no message, no `ai_usage` row and audit `chat.next_step_flagged`;
  - demoDraft plus insert passes and is sent;
  - Send Anyway sends and audits `chat.next_step_overridden`;
  - Use Rewrite, greeting-only and steps without `nextStep` are never flagged;
  - the details route returns the YAML values, audits, and is 404 on a step without `nextStep`;
  - advise under 40 characters gives null;
  - `NEXT_STEP_CHECK=off` gives the default false, and the setting is audited.
- `apps/api/src/audit-trail.test.ts`:
  - after flag, details, then send: three rows, newest first, with the right decisions, actors and tones;
  - `checkedBy` reads "Next Step Rule v1" on the flag row and "Message Check · {model} (mock)" on the sent row;
  - unlisted actions and `ai.call` are left out;
  - no row contains the draft text or any NRIC or phone pattern;
  - another chat's rows never appear;
  - 404 for an unknown chat.
- Scenario tests: the equality and must-pass checks in section 1.

### e2e
- `tests/e2e/16-next-step-audit.spec.ts`, with its own stack `tests/e2e/nextstep-stack.ts` (api 4028, sim 4128, web 5191, copied from `pause-stack.ts`, with `NEXT_STEP_CHECK` on and `SEND_PAUSE=off`).
- Steps:
  1. Open Mei Ling. Bring her to step 2 the way other specs do.
  2. Use **Agent Types an Incomplete Reply (Demo)**, then Send. The **No Next Step** panel shows and no new agent message is in the thread.
  3. Press **Find Verified Details**. The card shows "Booked for tomorrow, 10 am to 12 pm" and "Case DEMO-103655".
  4. Press **Add to Reply**, then Send. The message is in the thread and the panel has gone.
  5. Open **Audit Trail**. Rows show Reply Sent, Verified Details Retrieved and No Next Step, in that order, with "Next Step Rule v1" in Checked By.
- Nothing leaves this machine and the page throws no errors.
- Screenshots (1366 x 768, deviceScaleFactor 2) to `<E2E_OUT_DIR>/next-step`: `01-no-next-step`, `02-verified-details`, `03-sent`, `04-audit-trail`.

## 5. Done means
- `pnpm typecheck` shows 0 errors and `pnpm test` passes.
- Spec 16 passes, and specs 06, 08, 09, 12, 13, 14 and 15 still pass.
- `README.md` gets a short section, and `.env.example` gains `NEXT_STEP_CHECK`.
