# Phase 5 and 6 Contracts

All schemas are in `packages/contracts/src/index.ts`, block "Phase 5 and 6 shapes". Samples that parse are in `packages/contracts/src/contracts.test.ts`. Nothing existing was renamed or retyped; the `Event` union gained five members.

## Route Table

All routes need the demo session (the same auth as the existing routes). Unauthenticated calls return 401 `ApiError`; Live Production sessions return 403 `ApiError`. Every route that changes data or reveals a field writes `audit_events`.

| Route | Request | Response | Events | Audit action |
| --- | --- | --- | --- | --- |
| `POST /v1/surveys` | `SendSurvey` | `SendSurveyResponse` (201; 200 if `duplicate`; 404 unknown ticket) | `survey.sent` or `survey.held` | `survey.sent`, `survey.held` |
| `GET /v1/surveys?status=` | `SurveyListQuery` | `SurveyInsightsView` | none | none (read only) |
| `GET /v1/surveys/{id}` | none | `SurveyDetailResponse` (= `SurveyItem`; 404) | none | none |
| `POST /v1/surveys/mailbox/read` | `ReadMailbox` | `MailboxReadResponse` | per reply `survey.replied`, per insight `insight.created`, per evaluation `evaluation.created`, then `survey.mailbox_read` | `survey.mailbox_read`, `survey.reply_read`, `insight.created` |
| `POST /v1/evaluations` | `StartEvaluation` | `StartEvaluationResponse` (201; 200 if `duplicate`; 409 no reply yet; 404) | `evaluation.created` | `evaluation.created` plus the existing `ai.call` rows |
| `GET /v1/evaluations` | `EvaluationListQuery` | `EvaluationList` | none | none |
| `GET /v1/evaluations/{id}` | none | `EvaluationDetail` (404) | none | none |
| `POST /v1/evaluations/{id}/recommendation/approve` | `ApproveRecommendation` | `ApproveRecommendationResponse`; 409 `ApprovalConflict`; 403 and 404 `ApiError` | `evaluation.approved` | `evaluation.recommendation_approved` |
| `GET /v1/reviews?status=pending` | `ReviewListQuery` | `ReviewQueue` | none | none |
| `POST /v1/reviews/{id}` | `ReviewSubmission` (strict `ReviewOutcome`) | `ReviewResponse`; 400 override without reason; 404; 409 already reviewed (`ApiError`) | `review.completed` | `review.upheld` or `review.overridden`, plus `coaching.created`, `rubric.change_proposed`, `calibration.case_logged` or `knowledge.update_proposed` |
| `GET /v1/metrics/coverage` | `MetricsQuery` | `CoverageMetrics` | none | none |
| `GET /v1/metrics/spend?qaCostPerPersonRm=` | `SpendQuery` | `SpendMetrics` | none | none |
| `GET /v1/metrics/routing` | `MetricsQuery` | `RoutingMetrics` | none | none |
| `GET /v1/metrics/improvements` | `MetricsQuery` | `ImprovementsMetrics` | none | none |

Voice evaluation: there is no dedicated route. The Quality screen calls `GET /v1/evaluations/EV-88067` and reads `voice` (`VoiceEvaluation`). `voice` is null for every evaluation without a transcript. The screen's per-criterion log line (`.../criteria/N`) is not an API call; selecting a criterion only changes which `evidenceLines` ids the web highlights.

New event members: `survey.held`, `survey.mailbox_read`, `insight.created`, `evaluation.approved`. Existing `survey.sent`, `survey.replied`, `evaluation.created` and `review.completed` are unchanged. Refetch rules for the web: on `survey.*`, `insight.created`, `evaluation.*` refetch `GET /v1/surveys`; on `review.completed` refetch `GET /v1/reviews` and the metrics; on `evaluation.created` refetch `GET /v1/metrics/spend` and `/routing`.

## Notes for the API Builder

Which rows each route reads and writes:

| Route | Reads | Writes |
| --- | --- | --- |
| `POST /v1/surveys` | `tickets` (status decides sent or held), `customers`, `surveys` (duplicate check) | `surveys` (status, held_reason, sent_at), `audit_events`; sends SMTP to Mailpit |
| `GET /v1/surveys`, `/{id}` | `surveys`, `tickets`, `customers`, `evaluations`, `reviews`, `ai_usage`, `chats` (for `caseLink.chatId`), scenario `surveys.yaml` for `link` and `action` text | none |
| `POST /v1/surveys/mailbox/read` | Mailpit unread messages | `surveys` (status replied, score, reply_text, sentiment, themes, effort), `evaluations`, `ai_usage`, `audit_events`; marks Mailpit messages read |
| `POST /v1/evaluations` | `surveys`, `tickets`, `chats`, `messages`, scenario `quality.yaml` | `evaluations`, `ai_usage` (one row per model call), `audit_events` |
| `GET /v1/evaluations`, `/{id}` | `evaluations`, `ai_usage`, `reviews`; transcript and criteria from scenario `quality.yaml` | none |
| `POST .../recommendation/approve` | `evaluations` | `evaluations.approved_by` (and an approved time held in the audit payload, since the table has no column), `audit_events` |
| `GET /v1/reviews` | `evaluations` where route is human_reviewer, `reviews`; scenario `quality.yaml` for the override text | none |
| `POST /v1/reviews/{id}` | `evaluations`, `reviews` | `reviews` (outcome, reason, rubric_change, knowledge_change), `audit_events` |
| `GET /v1/metrics/*` | `ai_usage`, `evaluations`, `reviews`; scenario `metrics.yaml` for the simulated month | none |

Rules and derived values:

- **Held or sent.** A survey is held when its ticket is `open` or `disputed`, sent when `resolved`. The held reason text comes from `surveys.yaml` for today's scripted surveys, else the default in `apps/api/src/airis/close.ts`.
- **Mailbox match.** Match a reply to its survey by the case id in the subject, `Subject: How did we do? (Case DEMO-104233)`. The survey email recipient is a synthetic address that only Mailpit sees. Mark messages read after processing so a second read returns `read` of zero and `unreadAfter` of zero.
- **Insight.** `score` is the leading digit of the reply. `tone`: 4 or 5 positive, 3 mixed, 1 or 2 negative. `effort.level` is the word before the colon, lower-cased; `effort.text` is the whole line. `themes` is the stored string split on ` · `.
- **When an evaluation starts.** Score 3 or below, or the reply says the issue is unresolved (Mei Ling). Score 4 or 5 starts none: set `evaluationTriggered` false and `evaluationNote` to "Airis starts an evaluation when the score is 3 or below, or the reply says the issue is unresolved."
- **Escalation.** Use the existing `runWithEscalation` with threshold from config (0.80). `stages` always has three entries; stages not reached have `confidence` null and outcome `not_reached`. `route`, `routeLabel` ("No Escalation", "Escalated to Reference Model", "Escalated to Human Reviewer"), `confidenceLines` and `auditLines` use the exact wording in `surveys.yaml`. For new live evaluations, build the same lines from the real stage results.
- **Approval.** `approval.required` is `risk === "high"`. `blocked` is required and `approved_by` empty. `canApprove` is blocked and `reviewStatus` is not `pending`. A high-risk evaluation that is still waiting for human review returns 409 `review_pending`. The approver is the session's agent name in lower case ("chiew"); the label reads "Approved by Chiew · Logged". Approving twice returns 409 `already_approved`.
- **Review ids.** `:id` in `POST /v1/reviews/{id}` is the evaluation id (EV-88302). The `reviews` row id is new (`rev-<evaluationId>`). A second review of the same evaluation returns 409.
- **Review outcomes** (all text from `quality.yaml`): upheld gives a `coaching_item` with `upNext`. Overridden gives `outcomeText` "Overridden: " plus `over`, and `nextText` is `overNext`. The follow-up kind depends on which text it is: EV-88302 `rubric_proposal` (rubric "QA-Voice v2.8", store in `reviews.rubric_change`), EV-88317 `calibration_case`, EV-88329 `knowledge_update` (store in `reviews.knowledge_change`). Rule for the builder: if `overNext` starts "Rubric change proposed" use rubric, if "Approved knowledge updated" use knowledge, else calibration case. The reason stored is the request `reason`, or `suggestedOverride.explanation` if the web sends the button label.
- **Coaching items have no table.** Persist the item in the `audit_events` payload (`coaching.created`) and count it. Calibration counts are the `metrics.yaml` baseline plus live reviews: `reviewedCases` +1 per review, `overrides` +1 per override, `coachingItems` +1 per upheld review, `rubricChangesProposed` +1 per rubric proposal, `knowledgeArticlesUpdated` +1 per knowledge update. Live reviews are those whose `reviews.id` is not in the seed (seeded rows use `rev-EV-88140` style ids for evaluations that were reviewed before the demo; count only rows created after the seed, for example with `at` containing a time of day).
- **Calibration tiles** and `changes` lines are composed by the API, using the wording of the screen: "3 changes proposed, 2 approved into QA-Digital v3.2.", "6 articles updated from overridden findings.", "38 coaching items; the most common is confirming the fix before closing.", "3 fixes raised from recurring findings, tracked on the Coverage and ROI tab." with live counts substituted.
- **Spend recalculation.** Every call recomputes from `ai_usage` and the query. Lines are the `metrics.yaml` November lines plus the cost of live `ai_usage` rows (provider and tokens map to the input, output and transcription lines; rows seeded for EV-88213, EV-88140 and EV-88067 are already part of the month and must not be added again, so add only rows created after the seed). `totalAiCostRm` is the sum of the lines; `evaluations` is 80,412 plus live evaluations. Then: manual monthly = 30 × `qaCostPerPersonRm`; manual cost per evaluation = manual monthly ÷ 4,000; with Airis monthly = 5 × `qaCostPerPersonRm` + `totalAiCostRm`; cost per evaluation = with Airis monthly ÷ `evaluations`, rounded to 2 decimals. At RM 4,500 these are RM 135,000, RM 33.75, RM 37,490 and RM 0.47. `saving.monthlyRm` = manual monthly minus with Airis monthly; `saving.percent` is that divided by manual monthly. `table` strings use `en-MY` grouping with whole ringgit and 2 decimals for cost per evaluation.
- **Routing** counts are the `metrics.yaml` counts plus live evaluations by route; shares are count ÷ total to 1 decimal in the labels. `distillation` and its table come straight from `metrics.yaml` (shares from the route counts).
- **Improvements** map one to one to the `metrics.yaml` list. Ids `imp-1`, `imp-2`, `imp-3`. `status` verified gives tone `positive`, measuring gives `mixed`.
- **Voice evaluation.** The transcript, criteria and score 83 are not in the database; read them from `quality.yaml` for EV-88067. Line ids are `L0` to `L8` (zero-based position), criterion ids `K0` to `K5`, and `evidenceLines` use the line ids (the yaml numbers map to `L<n>`). `callLine` is "Voice · 28 Nov, 1:58 pm · 6:04 · Agent Hafiz · Ticket DEMO-103154 · Evaluated 3 minutes after the call ended". `summaryLine` is "Rubric QA-Voice v2.7 · airis-distilled v1.4 · confidence 0.88, no escalation".
- **Mock evaluator.** The `evaluate` and `survey_insight` mock tasks should return the scenario values for known surveys (S-2037, S-2033, S-2025, S-2041) so the first run matches the seeded evaluations exactly.

## Notes for the Web Builder

Render every string as given. Do not compute counts, shares, costs or labels. The web may map `Tone` to colours and may decide layout.

### Caira Survey Insights

| Screen element | Field |
| --- | --- |
| Four tiles | `SurveyInsightsView.tiles[]` (`label`, `value`, `note`) |
| Read Mailbox button | `POST /v1/surveys/mailbox/read`; enabled state from `mailbox.unread`; then refetch `GET /v1/surveys` and select the first id in `MailboxReadResponse.replies` |
| Mailbox row name, date, topic | `customerName`, `dateLabel`, `topic` |
| Status chip text and colour | `statusLabel`, `statusTone` (held grey, awaiting blue, positive green, mixed amber, negative pink) |
| Main heading and meta | `customerName` · `ticketId`; `topic` · "Survey " `id` |
| Outbound email box | header `sentLabel` or "Survey email · not sent"; body `email.body` (subject in `email.subject`); held: `heldReason` |
| Customer reply box | `reply.receivedLabel`, `reply.text`; none: `waitingNote` |
| Score and Sentiment card | `insight.score` of 5, `insight.sentiment`, tone from `insight.tone` |
| Themes card | `insight.themes` joined with " · " |
| Customer Effort card | `insight.effort.text` |
| Why, Linked to the Case card | `caseLink.explanation`, right text `caseLink.ticketId` |
| Action card | `action` |
| Evaluation not triggered card | `evaluationNote` |
| Airis Evaluation Triggered card | `evaluation.finding`, `rationale`, right text `evaluation.id` |
| Evidence card | `evaluation.evidenceLines` one per line |
| Confidence and Escalation card | `evaluation.confidenceLines`, right text `routeLabel` (stage details in `stages`) |
| Audit Record card | `evaluation.auditLines` |
| Recommendation card | `evaluation.recommendation`, right text `approval.label`, tone `approval.tone` |
| Approve Recommendation button | show when `approval.canApprove`; `POST /v1/evaluations/{id}/recommendation/approve` with `{}`; update from `approval` in the response |
| Caira API bar | the last call and its status |

Card order on the screen: score, evaluation, evidence, confidence, recommendation, audit, then themes, effort, link, action. Evaluation cards appear only when `evaluation` is non-null.

### Quality and ROI

| Screen element | Field |
| --- | --- |
| Headline cards, red accent | `CoverageMetrics.heads[]` (`accent` true gets the single red value); `disclosure` caption; month pill `monthLabel` |
| AI Spend table rows | `SpendMetrics.lines[]` (`item`, `volume`, `costRm`) |
| Total row | `totalRow` |
| How Evaluations Were Routed | `RoutingMetrics.routes[]`: `label`, `valueLabel`, bar width `share`, hover `tooltip`; caption `footnote` |
| QA Cost per Person stepper | on each click call `GET /v1/metrics/spend?qaCostPerPersonRm=<value>` (steps of 500, 1000 to 20000, start 4500) and render the response; shown value is `qaCostPerPersonRm` |
| Business Case table | `SpendMetrics.table[]` (`measure`, `manual`, `withAiris`); caption `footnote` |
| Verified Operational Improvements | `ImprovementsMetrics.improvements[]`; the fix cell reads `fix` plus " (from " `fromEvaluationId` ")"; status chip `statusLabel`, `tone` |
| Voice tab: transcript | `EvaluationDetail.voice.transcript[]` (`t`, `who`, `text`); header from `voice.callLine` and "Call Transcript · Kumar R. · Service Outage" from `voice.customerName` |
| Voice tab: score | `voice.score` / `voice.maxScore` ("83 / 100") |
| Voice tab: criteria buttons | `voice.criteria[]` (`name`, `result`, `why`); start with the first Not Met criterion selected |
| Highlighted lines | transcript lines whose `id` is in the selected criterion's `evidenceLines`; red tint when `result` is "Not Met", purple tint when "Met" |
| Calibration tiles | `ReviewQueue.calibration.tiles[]` |
| Human Review Queue cards | `ReviewQueue.reviews[]`: heading `id` · `channel` · "Agent " `agentName`; right text "Reference model confidence " `referenceConfidence` (2 decimals); `finding`; `evidence` |
| Uphold Finding button | `POST /v1/reviews/{id}` `{ "outcome": "upheld" }` |
| Override button | label "Override: " `suggestedOverride.reason`; sends `{ "outcome": "overridden", "reason": suggestedOverride.reason }` |
| Completed card text | `result.outcomeText` and `result.nextText`; amber background when overridden, green when upheld |
| Counts after a review | replace calibration with `ReviewResponse.calibration`, queue count `pendingCount` |
| What Reviews Changed This Month | `calibration.changes[]` (`label`, `text`, `tone` purple, green or amber bar) |
| Distilled Model Against Reference Model | `RoutingMetrics.distillationTable[]` |
| Airis API bar | the last call and status |

Load strategy: on opening the screen call coverage, spend, routing and improvements in parallel; load `GET /v1/reviews?status=pending` and `GET /v1/evaluations/EV-88067` when their tabs open. Review `status` of completed items stays in `GET /v1/reviews?status=all`, so a reload shows the same completed cards.

## Open Points

- The database has no table for coaching items, rubric proposals or calibration cases; the notes above store them in `audit_events` and `reviews` columns. Add tables only through both `schema.ts` and `ddl.ts`.
- `evaluations` has no score or approved-at column; voice score comes from `quality.yaml` and the approval time from the audit row.
- Seeded `ai_usage` rows cover only four of the 80,412 simulated evaluations, so the month totals come from `metrics.yaml` with live rows added on top.
