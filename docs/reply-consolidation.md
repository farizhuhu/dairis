# WhatsApp Reply Consolidation

Source: the demo owner's requirement "WhatsApp Reply Consolidation Requirement" (draft, 8 Dec 2026), sections FR, LM, AU, reporting, settings and acceptance.

All data is simulated:
- No call goes to Meta, a BSP or a real invoice.
- Business numbers use the 000 block.
- The BSP invoices are fictional records, labelled "Simulated".

Contracts live in `packages/contracts` (the "Reply consolidation" block). Wording, phrase lists, rates, the history generator settings and the invoices live in `packages/scenarios/data/whatsapp-cost.yaml`.

## 1. Story for the judges

The demo has three periods:

| Period | Months | What it shows |
|---|---|---|
| Baseline | Sep 2026 (free) and Oct 2026 (charged from 1 Oct) | Locked. Sizes the avoidable replies before any change. |
| Pilot | Nov 2026 | Kirana Care EN queue only, in warn mode. Simulated history with intervention and LLM logs. |
| Live | Dec 2026 | The chats played in the demo today, plus simulated history up to 6 Dec. Rollout to all queues. |

- **Rates:** RM 0.0564 per service message. 1,000 free service messages per business number per month.
- **Business numbers:**

  | Id | Name | Number | Queues |
  |---|---|---|---|
  | KM-CARE | Kirana Care | +60 3-0000 1000 | Kirana Care EN, Kirana Care BM |
  | KM-BIZ | Kirana Business | +60 3-0000 2000 | Kirana Business Care |

## 2. Rules (no LLM: FR2, FR3, FR6)

All rules live in one API module, `replies/rules.ts`. They are pure functions over text plus settings, unit-tested, and never in React.

- **Greeting-only (FR2).**
  - After lower-casing, removing punctuation and emoji, and removing the customer's first name, the reply contains only words from the greeting and thanks phrase list (YAML, EN and BM).
  - It has at most 12 words.
  - Example: "Hi Nadia, thanks for waiting!" is greeting-only. "Hi Nadia, Asia Roam is RM 38" is not.
- **Waiting note (FR4).** The reply matches a phrase on the waiting-note list (YAML), for example "let me check", "please hold on", "one moment", "sebentar ya", and has no other content beyond a greeting.
- **Exceptions (FR6).** These are never merged. Each can be switched off by the admin, and its patterns are editable in Settings.

  | Exception | When it applies |
  |---|---|
  | link | `http(s)://` or `www.` |
  | document | the `[Document: …]` marker |
  | payment | payment instructions (keywords such as "bank transfer", "account number", "DuitNow", "FPX", "pay to") |
  | legal | any legal disclaimer phrase from YAML |
  | topic_change | the brief's classification (Gold Cases section 7) changed between the held reply and the new one |

- **Merge.**
  - Parts are joined with a blank line, in order.
  - A part that is a pure waiting note is dropped when a later part arrives, because the answer replaces it.
  - The merged text is what the customer receives.

## 3. Sending: warn, block, hold and merge (FR2 to FR6)

`POST /v1/chats/{id}/messages` keeps its Airis message check (unconfirmed promises and so on). The reply rules run after it passes, in this order.

1. **Queue off.** If the chat's queue has consolidation off, the reply goes out at once, as today.
2. **Greeting-only.**
   - Warn mode: the response is `consolidation.status: "greeting_warning"` and nothing is sent. The agent can edit the reply or resend with `sendAnyway: true`.
   - Block mode: the response is `"greeting_blocked"` and `sendAnyway` is refused.
   - Both are logged (AU1).
3. **Exception.** The held reply, if any, goes out at once as its own message. Then the exception reply goes out at once. Both are logged with rule `exception_<kind>`.
4. **Hold.**
   - The reply joins the chat's hold (`chats.state.hold`) and the due time is reset to now plus `holdSeconds` (default 10).
   - A hold that holds only a waiting note is due at its first time plus `waitingNoteMaxHoldSeconds` (default 45). The customer is never left with nothing for long.
   - The hold never lasts beyond 60 s from its first part.
   - Each added part is logged: `held`, or `merged` once there are two or more.
5. **Debounce (LM5).** The same text again within `debounceSeconds` (default 2) changes nothing and makes no AI call. The web also locks Send for that time.

**Delivery.**
- The 1 s scheduler (`chats/scheduler.ts`) delivers a due hold, or the agent presses Send Now (`POST /v1/chats/{id}/hold/send`).
- Delivery writes one agent message with the merged text and the tag `Chiew · 2 Replies Sent as 1` (or `Chiew · Sent After Hold` for a single part).
- It publishes `message.received`; only then does the simulator see it and reply. It also writes one service-message row (section 5).
- Avoided messages = parts − 1, logged as `merged_sent` with the originals and the final text.
- Scenario steps advance at delivery, not at the first send.

**Edit.** `POST /v1/chats/{id}/hold/cancel` returns the parts to the composer, logged as `hold_cancelled`.

**Airis and bot messages (FR7).**
- Airis-to-customer and flow-builder texts are authored in YAML. `packages/scenarios` rejects any that is greeting-only, and any back-to-back pair that the merge rule would join.
- The live demo holds agent replies only. Airis messages are already written as one consolidated message, so holding them would only add delay.
- The history and the counts cover all three sender types.

## 4. Suggestions and questions (FR1, FR4, FR5)

- **FR1.** The context panel already exists: the Agent Brief, Customer Details, Customer Journey and Case Check. Add the open tickets and a "Last Conversation" line to the brief's Handover Summary block. They come from the scenario YAML.
- **FR4.**
  - The suggested reply is labelled "One Reply · Greeting, Context and Answer".
  - When the hold holds a waiting note, Airis shows the suggested answer with "Send as One Reply". That replaces the waiting note in the hold.
  - The text comes from the scenario YAML. In real mode the `suggest_reply` prompt asks for one consolidated reply.
- **FR5.**
  - Scenario steps may list `bundledQuestions` (YAML; Mei Ling and Jason have them).
  - The draft check (`POST /v1/chats/{id}/messages/check`) returns the questions not yet asked when the draft asks one of them.
  - The composer shows "Ask Everything in One Message" with Add Questions, which appends the missing questions.

## 5. LLM metering (LM1 to LM7)

- **LM1/LM2.**
  - A new AI task, `context_analysis`, runs once per customer message, when it arrives.
  - It is stored as `chats.state.analysis { version, summary, … }`, where `version` is the count of customer messages.
  - Sends and draft checks reuse it while the version is unchanged.
- **LM3.**
  - Every chat AI call gets `{ summary, last: the last 4 customer-facing messages }`, never the full history.
  - The metering row stores the tokens sent and `fullHistoryTokensEst`, an estimate at 4 characters per token for the full history, so the dashboard can show the difference.
- **LM4.**
  - `message_check` is cached by version and a hash of the draft.
  - A repeat check of the same draft at the same version is a cache hit: no model call, and audit `ai.cache_hit`.
- **LM6.**
  - The stable part (system prompt plus summary) is sent as cacheable.
  - The mock reports `tokensCached`: 0 on the first call of a version and the stable part after that.
  - The Anthropic provider sets `cache_control` and reads `cache_read_input_tokens`; the OpenAI provider reads `cached_tokens`.
  - Cached tokens are priced at 10% of the input rate.
- **LM7.**
  - `ai_usage` gains `chat_id`, `tokens_cached`, `full_history_tokens_est` and `cache_hit`.
  - Per-conversation totals appear on the dashboard.
- **FR2 and FR3 make no model call.** A test asserts this.

## 6. History, baseline, invoices

- **Service messages.** The new table `wa_service_messages` holds one row per outbound service message: id, at, month, business number, queue, conversation id, sender type (agent, airis or bot), text, `avoidable_rule` (null or the locked rule that classes it avoidable) and `charged`.
  - The seed generates Sep to Dec history deterministically, with a fixed seed, from the YAML templates and counts.
  - The volume is a mid-size telco support line: about 40,000 service messages a month on KM-CARE and about 25,000 on KM-BIZ before consolidation. December runs to 6 Dec, so it holds about 6/31 of a month. Past the 1,000 free messages the rest are charged.
  - The ROI report scales December to a whole month for the net per month, payback and break-even volume.
  - Live demo deliveries add rows for December.
  - `charged` is decided in time order: the first 1,000 per number per month are free. September is never charged.
- **Baseline (AU5).** `GET /v1/whatsapp-cost/baseline` returns the locked Sep–Oct figures and method, with `sha256` of both, `lockedAt` and `lockedBy`.
  - The method is the rules of section 2 with the phrase lists as of the lock. Comparisons always use the locked method, even if Settings change the live lists later.
  - `PUT` returns 409 "The baseline is locked" and writes audit `whatsapp_cost.baseline_change_refused`.
- **Intervention log (AU1).** The new table `reply_interventions` stores at, chat or conversation id, queue, business number, actor type and id, kind, rule, originals (JSON), final text and messages avoided.
  - The kinds are `greeting_warned`, `greeting_blocked`, `greeting_sent_anyway`, `held`, `merged`, `merged_sent`, `sent_after_hold`, `exception_sent`, `hold_cancelled` and `waiting_note_replaced`.
  - Seeded entries cover the pilot and December history. Live demo entries append to them.
- **LLM log (AU2).** The rows are the `ai_usage` rows, with the new columns. Seeded pilot and December rows use the id prefix `use-wa-`. The existing Quality and ROI metrics exclude that prefix, so their figures do not change.
- **Immutable (AU4).** SQLite triggers make `reply_interventions`, `wa_service_messages`, `ai_usage` and `audit_events` append-only.
  - UPDATE always aborts.
  - DELETE aborts unless the row is older than the retention days.
  - No route edits them. `db:reset` drops and recreates.
- **Reconciliation (AU3).** `whatsapp-cost.yaml` holds the simulated BSP (ADA) invoice per number per month for Oct and Nov: billed messages, amount in RM and invoice number `ADA-SIM-…`.
  - Each row is matched against our charged count.
  - The KM-BIZ November invoice has a deliberate +4 variance, with the note "4 marketing template messages billed to this number; not service replies". Its status is "Explained Variance".
  - September is "Not Charged (Before 1 Oct 2026)". December is "Invoice Due Jan 2027".

## 7. Dashboard and ROI (AU6, AU7, reporting)

There is a new tab, **WhatsApp Cost**, in Quality and ROI. All figures come from the API.

- **Overview by period**, with a filter by team or queue:
  - replies per conversation;
  - avoidable reply rate;
  - service messages per number against the 1,000 allowance (bars);
  - charged messages and Meta cost;
  - LLM calls, tokens (in, out, cached) and cost per conversation;
  - net saving.
- **ROI report:**
  - messages avoided;
  - Meta saving: per number per month, `max(0, sent + avoided − 1000) − max(0, sent − 1000)`, times the rate;
  - LLM spend for `context_analysis` and `suggest_reply` on WhatsApp chats;
  - development cost and monthly running cost (admin inputs);
  - net benefit;
  - payback in months.

  Every figure links to the log rows behind it (drill-down, filtered).
- **Baseline card:** locked badge, method and hash.
- **Reconciliation table** (Simulated).
- **Logs:** intervention log and LLM call log, filterable and paged.
- **Export:** `GET /v1/whatsapp-cost/export/{interventions|llm-calls|service-messages|roi}.csv`, as CSV that opens in Excel. Each export writes audit `whatsapp_cost.exported`.

## 8. Settings

The new card **Reply Consolidation** in Settings uses `GET` and `PUT /v1/settings/reply-consolidation`. Each changed key writes audit `settings.updated`.

| Setting | Default |
|---|---|
| Greeting-only mode | Warn (or Block) |
| Hold timer | 10 s (3–30) |
| Waiting-note maximum hold | 45 s (10–60) |
| Send debounce | 2 s (1–5) |
| Exceptions | each on or off, with its patterns |
| Queues | Kirana Care EN, Kirana Care BM and Kirana Business Care, each on or off; all on |
| Log retention | 2,555 days |
| Development cost | RM 8,000 |
| Monthly running cost | RM 150 |

The env `REPLY_CONSOLIDATION=off` turns every queue off by default. The e2e stacks for specs 01 to 08 and the unit tests use it, so their timings do not change. Spec 09 turns it on.

## 9. Demo walk

1. Open Nadia. Type "Hi Nadia!" and press Send. The warning "This reply is only a greeting…" appears; choose Add the Answer.
2. Send "Let me check the price for you." It is held, shown as `Held · Merges With Your Answer · Sends Alone in 0:44`.
3. Press Send as One Reply. The price answer replaces the waiting note, and the chat shows `Held · Sends in 0:09` with Send Now. It goes out as one message tagged "2 Replies Sent as 1".
4. Send a link. It goes out at once as `Sent Separately · Link`.
5. Click Send three times on the same draft. The LLM log shows one context analysis for the customer message and no extra checks.
6. Open Quality and ROI › WhatsApp Cost:
   - the baseline is locked;
   - the pilot saving;
   - today's live entries are at the top of the intervention log;
   - the reconciliation, including the explained variance;
   - export the CSVs.
7. In Settings, switch to Block. A greeting-only reply is now refused.

## 10. Tests

- **API (vitest):**
  - every rule (greeting EN and BM, names, waiting notes, each exception, topic change);
  - hold, merge and drop waiting notes; due times and the 60 s cap; debounce;
  - Send Now and cancel; delivery advances the step only once;
  - no model call for FR2 and FR3;
  - one `context_analysis` per customer message whatever the send count;
  - message_check cache hits;
  - metering columns;
  - append-only triggers (UPDATE and early DELETE abort);
  - baseline 409 and hash stable;
  - reconciliation statuses;
  - ROI formula with the allowance;
  - CSV exports and their audit;
  - settings validation and audit;
  - `REPLY_CONSOLIDATION=off`;
  - the YAML validations for Airis and bot texts.
- **Web unit:** the hold countdown labels and the formatters (RM, sen, payback months).
- **e2e** (`tests/e2e/09-reply-consolidation.spec.ts`, own stack, ports 4024/4124/5187): the demo walk above, checking each acceptance criterion. Screenshots at 1366×768, deviceScaleFactor 2, go to `<E2E_OUT_DIR>/whatsapp/`:
  - `greeting-warning.png`
  - `held-waiting-note.png`
  - `merged-sent.png`
  - `exception-link.png`
  - `cost-overview.png`
  - `roi-report.png`
  - `reconciliation.png`
  - `intervention-log.png`
  - `settings-reply-consolidation.png`
