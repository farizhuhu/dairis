# Gold Case Management and Gold Case Playbooks

Part of Airis. Approved examples of good handling (Gold Cases) and short checklists built from them (Playbooks) are reviewed by a second
authorised person, managed in one library and shown to agents in Agent Assist. Simulated data only.

- Contracts: `packages/contracts/src/index.ts`, block "Gold Case Management and Gold Case Playbooks" (plus `DemoSignIn.agentId`,
  `Session.role/team/permissions`, `AirisPanel.guidance`, event `guidance.updated`). Do not change a shape without changing the contract first.
- Seed and mock answers: `packages/scenarios/data/gold-cases.yaml`. No guidance text in code.

## 1. People and permissions

| id | Name | Role | Permissions | Takes chats |
|---|---|---|---|---|
| chiew | Chiew | Agent | gold_case.submit | yes (maxSlots 3, as today) |
| aisyah | Aisyah R. | QA Reviewer | gold_case.submit, gold_case.review | no (maxSlots 0, offline) |
| rina | Rina K. | Team Lead | gold_case.submit, gold_case.review | no (maxSlots 0, offline) |

- `agents` gains `role TEXT NOT NULL DEFAULT 'Agent'` and `permissions TEXT NOT NULL DEFAULT '[]'` (JSON array). The seed reads `staff:` from YAML.
- `POST /v1/auth/demo { mode, agentId? }` signs in as that person (default chiew; 404 unknown). Audited `auth.demo_signed_in` with `{ mode, agentId }`.
  Live Production rules are unchanged (still 403).
- `GET /v1/auth/demo-users` returns `DemoUsers`. The header's person chip offers **Switch Demo User**.
- Every `/v1/gold-cases*` and `/v1/playbooks*` route needs a session (Bearer, cookie or `?token=`): 401 `Sign in first`.
  Production-mode sessions follow the existing Quality guard.
- 403 messages, word for word:
  - no submit permission: `You do not have permission to submit Gold Cases`
  - no review permission: `You do not have permission to review Gold Cases`
  - deciding someone else's assignment: `This is assigned to <Name> for review. Only the assigned reviewer can decide it.`
  - deciding your own submission: `You submitted this. A different authorised reviewer must approve it.`

## 2. Routing and the two-person rule

- Every submission, revision and playbook version is assigned to the **first person in `staff:` order who holds `gold_case.review` and did not submit that version**.
  Chiew's go to Aisyah. Aisyah's go to Rina. Rina's go to Aisyah. If nobody qualifies: 409 `No other authorised reviewer is available`.
- Only the assigned reviewer may approve or return. The submitter can never decide their own version (checked even if routing changes).
- A QA score, however high, never creates or approves anything. Nomination is always a person's action, and approval is always a second person's.
- Withdrawal: any `gold_case.review` holder may withdraw an approved item, with a reason. Withdrawal only removes guidance, so it needs no second approver.

## 3. Statuses and versions

Tables (both `schema.ts` and `ddl.ts`):

```
gold_cases          (id PK 'GC-011', source_type CHECK qa_interaction|resolved_case|authored_example, source_ref TEXT NULL,
                     status CHECK pending_review|approved|returned|withdrawn, live_version INTEGER NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)
gold_case_versions  (id PK, gold_case_id FK, version INTEGER, status CHECK pending_review|approved|returned|superseded|withdrawn,
                     content TEXT JSON (GoldCaseContent minus identifiersRemoved), highlighted_turns TEXT JSON DEFAULT '[]', evidence TEXT JSON,
                     submitted_by, submitted_at, assigned_reviewer, decided_by NULL, decided_at NULL, decision_note NULL, UNIQUE (gold_case_id, version))
playbooks           (id PK 'PB-021', status CHECK as gold_cases, live_version INTEGER NULL, created_by, created_at)
playbook_versions   (id PK, playbook_id FK, version, status CHECK as versions, content TEXT JSON (PlaybookContent),
                     resolved_differences TEXT JSON DEFAULT '[]', submitted_by, submitted_at, assigned_reviewer, decided_by, decided_at, decision_note,
                     UNIQUE (playbook_id, version))
```

The header `status` is stored, but it is always set by this rule after every write:

1. `live_version` is set: **approved**. `revisionPending` = a pending version exists.
2. Else, a pending version exists: **pending_review**.
3. Else, the latest version is returned: **returned**.
4. Else: **withdrawn**.

Transitions:

| Action | Route | Effect |
|---|---|---|
| Submit | `POST /v1/gold-cases` | GC-(max+1), v1 pending, assigned. Audit `gold_case.submitted` |
| Revise | `POST /v1/gold-cases/{id}/revisions` | New pending version. The approved version stays live until this one is approved. 409 `A revision is already waiting for review`; 409 `Nothing changed` when the content equals the latest version. Audit `gold_case.revised` |
| Approve | `POST /v1/gold-cases/{id}/decision {decision:"approve", note?}` | Pending → approved; the old live version → superseded; `live_version` = new. Audit `gold_case.approved`. Event `guidance.updated` |
| Return | `{decision:"return", reason}` | Pending → returned, reason in `decision_note`. Audit `gold_case.returned` |
| Withdraw | `POST /v1/gold-cases/{id}/withdraw {reason}` | Live version → withdrawn; `live_version` = null. 409 unless approved. Audit `gold_case.withdrawn`. Event `guidance.updated`. Suspends approved playbooks that cite it (below) |

Playbooks use the same routes under `/v1/playbooks`, the same rules and the audit names `playbook.*`. Differences:

- **Material change.** Any change to `PlaybookContent` except `stpCandidate` and `stpNote` needs fresh approval (a revision).
  A revision that changes only STP fields: 409 `No material change. Use the STP flag instead.`
- **STP flag.** `POST /v1/playbooks/{id}/stp { stepId, candidate, note }` (review permission) changes the flag in place on the live and pending versions.
  Audit `playbook.stp_flagged`. Approval never authorises automated execution: `automationAuthorised` is always the literal `false`.
- **Suspended.** An approved playbook is suspended while any linked Gold Case is not approved (withdrawn, for example).
  - `suspendedReason` reads `Linked Gold Case GC-012 was withdrawn`.
  - Withdrawing the Gold Case writes `playbook.suspended` for each affected playbook and publishes `guidance.updated` (reason suspended).
  - A suspended playbook never reaches Agent Assist. Approving a revision that no longer cites the withdrawn case lifts the suspension.
- **Body.** `POST /v1/playbooks` and `/revisions` take `PlaybookSubmission` (`PlaybookContent` plus `resolvedDifferences` from the Airis draft, default `[]`), stored in `resolved_differences`.
- **Submitting a playbook** needs every linked Gold Case to be approved and in the playbook's category. 409 otherwise: `GC-018 is not approved`.

## 4. Submission paths (one form, one queue)

| Path | Where | sourceType / sourceRef | Prefill |
|---|---|---|---|
| Quality monitoring | Quality › Post-Call Voice Evaluation: **Nominate as Gold Case** | `qa_interaction` / `EV-88067` | Turns L0 to L8 to highlight (at least one); QA score 83/100; category Broadband, scenario Area Outage (from ticket DEMO-103154 "Service › Outage") |
| Case review | Workbench: Chat Closed card when Resolved, **Nominate as Gold Case**. Also Gold Cases › New Submission › Resolved Case picker | `resolved_case` / ticket id | Case reference, category and scenario from the ticket category |
| Worked example | Gold Cases › New Submission › Authored Example | `authored_example` / null | Write the example, or upload one `.txt` or `.md` file (≤ 50 KB, read as text in the browser) |

- `GET /v1/gold-cases/sources?sourceType=` lists what can be nominated:
  - resolved tickets, newest first
  - evaluations with a QA result: the voice evaluation EV-88067, and human reviews that are complete
- `GET /v1/gold-cases/prefill` returns `GoldPrefill`.
  - 409 `Only a resolved case can be nominated` when the ticket is not resolved.
  - 409 `Only a reviewed interaction can be nominated` when there is no QA result.
- **Identifier scan.** Runs on the server over title, handling, applies-when, example content, reviewer notes and the highlighted turn text, on every submit and revision. It looks for:
  - NRIC (`\d{6}-\d{2}-\d{4}`)
  - phone (`+60…`)
  - email
  - postcode (`\b\d{5}\b`)
  - any customer's full name or first name from the `customers` table, matched as a whole word, case-insensitive

  Any hit returns 422 `IdentifierFindings` with the `error` `Remove customer identifiers before submitting`. Each finding gives the field, the kind, and the match masked to its first and last characters (e.g. `N···a`).
  It also writes audit `gold_case.identifiers_blocked` with `{ fields, kinds }` and no matches.
- `identifiersRemoved` must be `true` (zod literal).
- Highlighted turns are copied into `highlighted_turns` when submitted, so later transcript changes do not alter an approved case.

## 5. Library and review

- `GET /v1/gold-cases?q=&categoryId=&sourceType=&status=`: `q` matches id, title, handling and applies-when (case-insensitive).
  Order: pending first, then approved by `lastApprovedAt` (newest first), then the rest.
- `GET /v1/gold-cases/{id}` returns `GoldCaseDetail`:
  - `sameCategory`: approved cases in the same category, excluding itself, with `similarity` (word overlap: Jaccard of lower-case words of 3+ letters, handling + applies-when) and `hint`.
  - `history`: `audit_events` where `target` = id, oldest first, each with a plain summary, e.g. `Approved version 1 · Aisyah R.`
- `GET /v1/gold-cases/queue`: pending versions of Gold Cases **and** Playbooks, oldest first, with `assignedToMe`.
- Names shown are display names (`Aisyah R.`). Audit `actor` is the person id (`aisyah`). Ids: `GC-` and `PB-` plus three digits (`GC-014`); new ones take the next free number.
- Every route that changes data writes `audit_events`.

## 6. Playbook drafting

- `POST /v1/playbooks/draft` runs the new Airis task `playbook_draft` through `ctx.ai.run`, so it is metered in `ai_usage`. Audit `playbook.drafted` with `{ goldCaseIds, differences }`.
- **Mock provider**
  - Answers from `playbookDrafts` in YAML, matched on the set of Gold Case ids.
  - For any other set it builds a fallback at confidence 0.6, with no differences:
    - verify: one `identity_verified` check (`playbookDraftDefaults.verifyIdentity`)
    - steps: each line of the first case's handling, then lines from the other cases that are not already present, each `agent_confirms`, up to 10
    - title: the scenario label
    - applies-when: the first case's
    - escalate and close: from the defaults
- **Real providers** get a prompt that asks for `{ draft, differences }`. The output is validated against `PlaybookDraft` and `PlaybookDifference`.
- Where linked cases disagree, the draft holds a decision step with one branch per option, each with an empty `when`. The web app shows **Where the Linked Cases Differ** and does not let the reviewer submit until every branch has its `when`. `PlaybookContent` also rejects an empty `when` (400).

## 7. Agent Assist: Agent Brief and opened playbook

This replaces the earlier single guidance card. The visual reference is the two mockups in the user's request: Agent Brief state and opened Playbook state. The live chat and composer stay in the centre; both states render inside the Airis column.

**Classification** (server, deterministic, works offline):
- Scan the chat's customer messages, newest first. The first message holding any scenario `cues` decides; the scenario with the most cue hits in it wins. Ties go to the handover intent's category, then taxonomy order.
  - Matching is case-insensitive, with curly quotes folded.
  - `basis` reads `Customer said: "How much is it? I don't want a huge bill."` (cut to 80 characters).
- If no message has a cue, the handover intent's scenario applies.
- Both of those are `strong`. With neither, `classification` is null and no playbook is recommended.
- The result changes only when a newer customer message points elsewhere, so the recommendation does not resurface on every message.
- Nadia:
  - "will my data work" gives Roaming activation (PB-021).
  - "How much is it? I don't want a huge bill." gives Price inquiry (PB-022).

**AirisPanel.brief** (`AgentBrief`), for every panel the API returns, closed chats included:
- **now:** the chat YAML's `briefTopics[scenarioId]`, else the classification label. Nadia after the price question: `Tokyo roaming price inquiry`.
- **playbook:** the newest approved, not suspended playbook for the classified scenario within the assigned agent's team. At most one; null without a strong match.
  - `goldCaseCount` counts its linked Gold Cases that are approved and in that team. For PB-022 it is 1: GC-014 counts, GC-019 is Business Care only.
- **soFar:** the `doneLabel` of each done item of that playbook in order. Without a playbook, `Identity verified` once verified. Otherwise empty.
- **next:** the playbook's current item text (`playbook`), else the panel's task title or next agent action (`airis`).
- **article:** the scenario's `articleId` from `knowledgeArticles`.
- **recommendationKey:** `PB-022:v1`, or null.

**Item states** (per chat; confirmations in `chats.state.playbook["PB-022:v1"][itemId]`; a new version starts clean). Only verified system data or the agent completes an item:

| Signal | Completes when | doneBy · evidence |
|---|---|---|
| `identity_verified` | the chat is verified | system · `Identity verified · 3 of 3 checks` |
| `case_opened` | a case is opened or a ticket exists on close | system · `Case DEMO-104233 opened` |
| `agent_said` | a keyword is in a reply the agent sent (passed the Airis check, on record) | system · `In your sent reply: "…"` |
| `customer_said` | never on its own. Sets `suggestion` `Customer said: "…"`; the agent confirms | agent |
| `agent_confirms`, decisions | the agent confirms or chooses a path | agent |

- `next` / `confirm` is the first item not done; it is the **Current Step**. `confirm` is used when the agent must act (`agent_confirms`, `customer_said`, decisions).
- Items are numbered `1…n`: checks first, then steps.

**Routes:**
- `GET /v1/chats/{id}/playbooks/{playbookId}` returns `PlaybookRun`.
  - 404 when the playbook is not approved, is suspended or is outside scope.
  - `applies` is false when the classification's scenario differs from the playbook's. `appliesNote` then reads `This playbook may no longer apply. Airis now reads the conversation as: <label>.`
  - `references` holds only approved linked Gold Cases in scope. Unapproved, withdrawn and out-of-scope ones are left out.
- `POST /v1/chats/{id}/playbook/confirm { playbookId, itemId, branch? }` runs under the chat lock.
  - It writes audit `playbook.item_confirmed`, publishes `airis.updated`, and returns `ConfirmPlaybookResponse { chatId, panel, run }`.
  - 409 `Daisy checks this from system records` for `identity_verified`, `case_opened` and `agent_said` items.
  - 400 for a decision without a valid branch. 404 for an unknown playbook or item.
- `GET /v1/chats/{id}/gold-cases/{goldCaseId}` returns `AssistGoldCase`: the approved live version, passed through the audit `redact()` again.
  - `policyNote` reads `Use the current approved article for policy and pricing: <article title>.`, using the playbook scenario's article, else the case scenario's.
  - 404 `This Gold Case is not available` when it is not approved or not in scope.
  - Audit `gold_case.viewed` with `{ chatId, goldCaseId, version }`.
- `GET /v1/knowledge/{id}` returns `KnowledgeArticle` (signed in).
- `guidance.updated` (approve, withdraw, suspend, STP) makes the web app refetch the panel and any opened playbook.

**Governance.** Playbooks are advisory.
- Nothing in Agent Assist sends a reply, opens a case or changes a service.
  - Replies go through the composer and the Airis check.
  - The case goes through Case Check's own button.
  - Activation is done by the agent in Daisy and then confirmed.
- `automationAuthorised` is always `false`. STP flags never execute anything.

## 8. Web (copy and layout)

- **Navigation.** A new top tab, **Gold Cases**, with sub-tabs:
  - **Library**: search, plus filters for Category, Source Type and Status.
  - **Review Queue**: shows a count and **Assigned to Me** first.
  - **Playbooks**.
- **Routes**
  - `/gold-cases`
  - `/gold-cases/queue`
  - `/gold-cases/new?sourceType=&sourceRef=`
  - `/gold-cases/{id}`
  - `/gold-cases/playbooks`
  - `/gold-cases/playbooks/new`
  - `/gold-cases/playbooks/{id}`
- **Source chips must never be confused.**
  - Real cases: a solid chip with a check icon, `Real Case · Resolved` or `Real Case · QA Reviewed`.
  - Authored examples: a dashed lavender chip with a pencil icon, `Authored Example`.
- **Status pills** (pastel, with text):
  - `Pending Review`
  - `Approved`
  - `Revision Pending`
  - `Returned`
  - `Withdrawn`
  - `Suspended`
- **Fixed lines**
  - Submit page: `A high QA score does not publish a Gold Case. A different authorised reviewer must approve it.`
  - Playbook pages: `Approval publishes agent guidance only. It does not authorise automated execution.`
  - STP chip: `STP Candidate · Not Automated`
- **Playbook editor** shows and edits each item's `doneLabel` ("Shown in So Far As"), `detail` ("Instruction"), `articleId` ("Knowledge Article", select) and the playbook `notice`.
- **Header person chip:** `Chiew · Kirana Care EN` (name · team), with role and **Switch Demo User** in the menu.
- **Airis column, Agent Brief state** (mockup 2), top to bottom:
  1. **Agent Brief** card:
     - `Now · …`, `So Far · …` (items joined with " · ", or `Nothing yet`) and `Next · …`, each with an icon.
     - A divider.
     - **Recommended Knowledge Article** row: title and **Open Article**.
     - **Recommended Playbook** row: title, `1 Approved Gold Case`, and **Open Playbook** (solid purple). The row is hidden when `brief.playbook` is null. Mark it `Updated` once, only when `recommendationKey` changes for that chat.
     - **Handover Summary** inside the brief (path, summary, intent, language).
     - **View Full Timeline** directly below it. It expands Customer Journey downward inside the Airis column and collapses again.
  2. **Case Check** with its applicable case button (**Open a New Case**, etc.), below the brief.
  3. The remaining cards as today.
- **Airis column, Playbook state** (mockup 1):
  - The column header reads `PLAYBOOK` beside the Airis logo, with **← Back to Agent Brief** and then the playbook title.
  - Numbered step cards: `Completed` (green tick, pastel green), `Current Step` (purple outline), `Pending`.
  - The current step expands to show its instruction, any decision paths (one button per path), the suggestion or Confirm button, and the article with **Open Article**.
  - The `notice` appears as an info line under the steps.
  - The **Gold Case Reference** card lists each reference: ID · title, source chip, `Approved`, and **View Gold Case**.
  - A not-applicable banner shows when `applies` is false.
- **Article and Gold Case views.** Open Article and View Gold Case open inside the Airis column too, each with a back control to where the agent came from.
  - The Gold Case view shows the policy note, and labels an authored example as a worked example.
- **Preserved state.** Switching between Brief, Playbook, Article and Gold Case views never touches the selected chat or the unsent draft. The opened view is remembered per chat.
- **Copy rules.** Title Case for titles, buttons, tabs, step names and table headers; sentence case for body text. The mockups use sentence-case buttons; the user's Title Case rule wins. Red `#C8102E` is at most one accent per screen and is never used for errors.

## 9. Demo walk (also the e2e and video order)

1. Chiew opens Nadia's chat.
   - The Agent Brief shows `Now · Tokyo roaming before travel` and recommends Roaming Activation Before Travel.
2. Chiew verifies Nadia, and she asks "How much is it? I don't want a huge bill."
   - The brief changes to `Now · Tokyo roaming price inquiry`, `So Far · Identity verified` and `Next · Explain price and when charges begin`.
   - It recommends **Roaming Price Inquiry** (`1 Approved Gold Case`) and the article **Japan Roaming: Prices and Charging**.
3. Chiew opens the playbook.
   - It shows `1. Verify identity` as Completed, `2. Explain price and when charges begin` as the Current Step (with Open Article), then steps 3 and 4 as Pending, and the notice `Proceed with activation only after consent.`
   - The reference GC-014 opens inside Airis. GC-019 never shows.
4. Chiew goes Back to Agent Brief.
   - The chat and the unsent draft are unchanged.
   - View Full Timeline expands Customer Journey, and Open a New Case is still there.
5. Chiew sends the rewrite: step 2 becomes Completed from the sent reply.
   - Nadia says "Please go ahead!", shown as a suggestion. Chiew chooses "The customer clearly agrees".
   - Open a New Case completes Log the Outcome.
6. Chiew closes as Resolved and selects **Nominate as Gold Case**. The form is prefilled with DEMO-104233; the result reads `Sent to Aisyah R. for review`.
7. Chiew switches to Aisyah. In Quality › Post-Call Voice Evaluation, Aisyah selects **Nominate as Gold Case**, highlights turns and sees QA 83/100. It goes to Rina.
8. In the Review Queue, Aisyah opens Chiew's submission.
   - **Same Category** shows GC-011 as a possible duplicate.
   - Aisyah returns it with a reason.
9. Aisyah authors an example from an uploaded `.md` file. It goes to Rina.
10. Aisyah creates a playbook: Broadband › Intermittent Connection, linked to GC-013 and GC-015.
    - **Draft With Airis** shows where the cases differ. Aisyah fills in when each path applies and submits; it becomes PB-023 and goes to Rina.
11. Aisyah switches to Rina.
    - Rina approves PB-023 and the QA nomination, and flags an STP candidate.
    - Rina withdraws GC-014. PB-022 is suspended, so Nadia's brief no longer recommends it.
12. Rina switches back to Chiew. Mei Ling's brief recommends the new broadband playbook; "Line test run" ticks from Chiew's sent reply.

## 10. Tests

- **API** (`apps/api/src/gold-*.test.ts`): the transitions table, the two-person rule, routing, the identifier scan, material versus STP-only, suspension, scope (GC-019), and the mock draft. Plus:
  - classification and its stickiness (Nadia's two scenarios; a message without a cue does not change it)
  - brief fields at each Nadia step
  - signal rules (customer_said never completes alone; agent_said only from sent replies)
  - the PlaybookRun `applies` flag after a topic change
  - references filtering (GC-019 hidden, GC-020 pending never counted)
  - the AssistGoldCase 404 and audit
  - the confirm route's codes
  - knowledge route
- **e2e** (`tests/e2e/07-gold-cases.spec.ts`): the user's Tokyo checks in section 9 steps 1 to 5 (both states at 1366×768), plus one test per Gold Case acceptance check:
  - three paths reach one queue
  - a second person must approve before Agent Assist shows the item
  - compare and return with a reason
  - real versus authored labels
  - the playbook draft differences gate
  - withdrawal removes the recommendation
