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
| daniel | Daniel T. | Team Lead | gold_case.submit, gold_case.review | no (maxSlots 0, offline) |

- `agents` gains `role TEXT NOT NULL DEFAULT 'Agent'` and `permissions TEXT NOT NULL DEFAULT '[]'` (JSON array). The seed reads `staff:` from YAML.
- `POST /v1/auth/demo { mode, agentId? }` signs in as that person (default chiew; 404 unknown). Audited `auth.demo_signed_in` with `{ mode, agentId }`.
  Live Production rules are unchanged (still 403).
- `GET /v1/auth/demo-users` returns `DemoUsers`. The header's person chip offers **Switch Demo User**.
- Every `/v1/gold-cases*` and `/v1/playbooks*` route needs a session (Bearer, cookie or `?token=`): 401 `Sign in first`.
  Production-mode sessions follow the existing Quality guard.
- 403 messages, word for word:
  - no submit permission: `You do not have permission to submit Gold Cases`
  - no review permission: `You do not have permission to review Gold Cases`
  - deciding someone else's assignment: `This is assigned to <Name>. Only the assigned reviewer can decide it.`
  - deciding your own submission: `You submitted this. A different authorised reviewer must approve it.`

## 2. Routing and the two-person rule

- Every submission, revision and playbook version is assigned to the **first person in `staff:` order who holds `gold_case.review` and did not submit that version**.
  Chiew's go to Aisyah. Aisyah's go to Daniel. Daniel's go to Aisyah. If nobody qualifies: 409 `No other authorised reviewer is available`.
- Only the assigned reviewer may approve or return. The submitter can never decide their own version (checked even if routing changes).
- A QA score, however high, never creates or approves anything. Nomination is always a person's action, and approval is always a second person's.
- Withdrawal: any `gold_case.review` holder may withdraw an approved item, with a reason. Withdrawal only removes guidance, so it needs no second approver.

## 3. Statuses and versions

Tables (both `schema.ts` and `ddl.ts`):

```
gold_cases          (id PK 'GC-1001', source_type CHECK qa_interaction|resolved_case|authored_example, source_ref TEXT NULL,
                     status CHECK pending_review|approved|returned|withdrawn, live_version INTEGER NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)
gold_case_versions  (id PK, gold_case_id FK, version INTEGER, status CHECK pending_review|approved|returned|superseded|withdrawn,
                     content TEXT JSON (GoldCaseContent minus identifiersRemoved), highlighted_turns TEXT JSON DEFAULT '[]', evidence TEXT JSON,
                     submitted_by, submitted_at, assigned_reviewer, decided_by NULL, decided_at NULL, decision_note NULL, UNIQUE (gold_case_id, version))
playbooks           (id PK 'PB-2001', status CHECK as gold_cases, live_version INTEGER NULL, created_by, created_at)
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
  - `suspendedReason` reads `Linked Gold Case GC-1002 was withdrawn`.
  - Withdrawing the Gold Case writes `playbook.suspended` for each affected playbook and publishes `guidance.updated` (reason suspended).
  - A suspended playbook never reaches Agent Assist. Approving a revision that no longer cites the withdrawn case lifts the suspension.
- **Body.** `POST /v1/playbooks` and `/revisions` take `PlaybookSubmission` (`PlaybookContent` plus `resolvedDifferences` from the Airis draft, default `[]`), stored in `resolved_differences`.
- **Submitting a playbook** needs every linked Gold Case to be approved and in the playbook's category. 409 otherwise: `GC-1007 is not approved`.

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
- Names shown are display names (`Aisyah R.`). Audit `actor` is the person id (`aisyah`).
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

## 7. Agent Assist (live guidance)

`AirisPanel.guidance` is computed on the server for every panel the API returns:

- **Scenario.** The chat's scenario is found from its handover intent through `taxonomy[].scenarios[].intents`. Nadia (`roaming_activation`) maps to Roaming Activation Before Travel. Mei Ling (`connection_fault`) maps to Intermittent Connection. No match gives `guidance: null`.
- **Scope.** The scope is the team of the agent the chat is assigned to (`agents.team`). Unassigned gives `null`.
- **goldCases.** Approved live versions for that scenario whose `teamScope` includes the team. Real cases come first, at most 3.
  - `sourceLabel`:
    - `Real Resolved Case · DEMO-102977`
    - `Real QA Reviewed Call · EV-88067`
    - `Worked Example · Authored, Not a Real Customer Outcome`
  - GC-1008 (Business Care only) never shows for Chiew.
- **playbook.** The newest approved, not suspended playbook for that scenario and team. Its items are the verify checks first, then the steps, in order.
  - An item is **done** when its signal is met:

    | Signal | Met when | doneBy |
    |---|---|---|
    | `identity_verified` | `chats.verified` | system; evidence `Identity verified · 3 of 3 checks` |
    | `case_opened` | an opened case, or a ticket on close | system |
    | `customer_said` / `agent_said` | any keyword appears in that sender's messages (case-insensitive, curly quotes folded) | conversation; evidence is the first matching message, quoted and cut to 80 characters |
    | `agent_confirms`, or any decision | the agent confirms it | agent |

  - Every item carries `checkSource` (conversation, system or agent), so the card can say where Daisy will look before it is done.
  - `next` is the first item not done. Its status is `confirm` when `needsAgentConfirmation` is true (`agent_confirms` or decision), else `next`.
  - Later items can already be done; they show as done.
- **Confirming.** `POST /v1/chats/{id}/playbook/confirm { itemId, branch? }` runs under the chat lock.
  - It stores `state.playbook["PB-2001:v3"] = { branch, at }` in `chats.state`.
  - It writes audit `playbook.item_confirmed` with `{ chatId, playbookId, version, itemId, branch }`, publishes `airis.updated`, and returns `ChatActionResponse`.
  - 409 `Daisy checks this from the conversation or system records` for an item whose signal is not `agent_confirms` and is not a decision.
  - 400 when a decision has no valid `branch`.
  - 404 when no live playbook applies.
- **Events.** On `guidance.updated` the web app refetches the panel for the selected chat. Withdrawing a Gold Case removes it from the card at once.

## 8. Web (copy and layout)

- **Navigation.** A new top tab, **Gold Cases**, with sub-tabs:
  - **Library**: search, plus filters for Category, Source Type and Status.
  - **Review Queue**: shows a count and **Assigned to Me** first.
  - **Playbooks**.
- **Routes**
  - `/gold-cases`
  - `/gold-cases/new?sourceType=&sourceRef=`
  - `/gold-cases/{id}`
  - `/gold-cases/playbooks`
  - `/gold-cases/playbooks/new`
  - `/gold-cases/playbooks/{id}`
- **Source chips must never be confused.**
  - Real cases: a solid chip with a check icon, `Real Case · Resolved` or `Real Case · QA Reviewed`.
  - Authored examples: a dashed lavender chip with a pencil icon, `Authored Example`.

  Use the same chips in the library, the detail page and Agent Assist.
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
- **Agent Assist card.** **Gold Case Guidance** sits in the Airis column under the recommendation card.
  - The playbook's **Next Step** is always visible: the item text, how Daisy knows (`From Conversation`, `From System Data`, `Confirmed by You`), and a **Confirm** button or one button per branch.
  - Then **Show Full Checklist (3 of 7 Done)** and the citations.
  - An authored example reads as a worked example and never says "resolved" or "customer".
- **Identity.** The header's person chip shows the name and role, with **Switch Demo User**.
- **Permissions.** Buttons follow the session's permissions:
  - Hide **Nominate as Gold Case** without submit permission.
  - Show **Approve** and **Return With Reason** only to the assigned reviewer.
  - Show **Withdraw** only to reviewers.
  - The server checks all of these again.
- **Copy rules.** Title Case for titles, buttons, tabs and table headers; sentence case for body text. Red `#C8102E` is at most one accent per screen and is never used for errors.

## 9. Demo walk (also the e2e and video order)

1. Chiew opens Nadia's chat.
   - Gold Case Guidance shows GC-1001 (Real Case) and GC-1002 (Authored Example), never GC-1008.
   - The Playbook card shows the next step. Verification and "Tokyo" tick themselves. "No add-on already active" asks Chiew to confirm.
   - The trip-length decision offers two paths.
2. Chiew closes Nadia's chat as Resolved and selects **Nominate as Gold Case**. The form is prefilled with DEMO-104233. Chiew submits; the result reads `Sent to Aisyah R. for review`.
3. Chiew switches to Aisyah. In Quality › Post-Call Voice Evaluation, Aisyah selects **Nominate as Gold Case**, highlights turns, sees QA 83/100 as evidence and submits. It goes to Daniel.
4. In the Review Queue, Aisyah opens Chiew's submission.
   - **Same Category** shows GC-1001 as a possible duplicate and GC-1002 and GC-1008 as same scenario.
   - Aisyah returns it with a reason.
5. Aisyah authors an example by uploading a `.md` file. It goes to Daniel.
6. Aisyah creates a playbook: Broadband › Intermittent Connection, linked to GC-1003 and GC-1004.
   - **Draft With Airis** shows `What to do after the line test` differing between the cases.
   - Aisyah fills in when each path applies and submits. It goes to Daniel.
7. Aisyah switches to Daniel.
   - Daniel approves the playbook and the QA nomination, and flags step s1 as an STP candidate.
   - Daniel withdraws GC-1002. PB-2001 is suspended, and Nadia's card loses GC-1002 and the roaming playbook.
8. Daniel switches back to Chiew. Mei Ling's chat shows the new broadband playbook. "Line check" ticks itself from the conversation.

## 10. Tests

- **API** (`apps/api/src/gold-*.test.ts`): the transitions table, the two-person rule (both 403s), routing order, the identifier scan (each kind), material versus STP-only revision, suspension on withdraw, scope filtering (GC-1008), Agent Assist signals for Nadia, confirm route codes, an audit row per write, and the mock draft (fixture and fallback).
- **e2e** (`tests/e2e/07-gold-cases.spec.ts`), one test per acceptance check:
  - three paths reach one queue
  - a second person must approve before Agent Assist shows the item
  - compare and return with a reason
  - real versus authored labels
  - the playbook draft differences gate, plus next step and confirm in the Workbench
  - withdrawal removes the guidance
