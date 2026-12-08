# Multiple Inquiries and Find an Account

Asked for by the demo owner on 8 Dec 2026. A chat starts with one inquiry: the account the customer came in about. When the customer asks about another account in the same chat, the agent finds that account and adds it as a new inquiry. Each inquiry has its own identity checks; a different owner's account also needs that owner's authorisation. All data is fictional (CLAUDE.md hard rules).

Approved mock-up: inquiry bar under the customer's name, Customer Details as one closed line for the selected inquiry, Find an Account sliding over the Airis column, the Airis hint under the customer's message, and an "Inquiry 2 · Verify First" card at the top of the Airis column.

## 1. Words

- **Inquiry**: one account plus one topic inside a chat. Inquiry 1 is the chat's own customer account. Inquiries 2, 3 and so on are added by the agent.
- **Relation** of an added account to inquiry 1's customer:
  - `same_owner`: the same NRIC (or the same passport when both have one).
  - `third_party`: a different owner. The account holder must authorise before checks start.
- **Checks**: 3 identity checks per inquiry, answered by the customer. Answers are tokens (`[answer:...]`), counted but never stored or logged, exactly like inquiry 1 today.

## 2. Data

### Customers (packages/db `customers`, schema.ts and ddl.ts)
Add nullable columns:
- `account_no`: `KM-` and 8 digits, such as `KM-30004411`.
- `email`: always `@example.com`.
- `passport_masked`, `passport_full`: format `K0000` and 4 digits, such as `K00004120` (the `0000` block marks it as simulated).

Every account is one `customers` row, as today.

### Scenario YAML
- Each chat scenario's `customer` gets `accountNo` and `email`, and may get `passportFull` and `passportMasked`.
- Each chat scenario gets `inquiryTopic`, the label of inquiry 1, such as `WiFi Drops` for Mei Ling.
- Optional `anotherAccount: { text }` is the line the customer sends when the presenter uses **Customer Asks About Another Account (Demo)**:
  - Mei Ling: "Also, can you check my other line, 012-000 4411? The bill looks wrong." This is the same owner.
  - Nadia: "Can you also add roaming for my husband's line, 016-000 5521? He is travelling with me." This is a third party.
- New `packages/scenarios/data/accounts.yaml`:
  - `directory`: accounts that are not chats. At least:
    - `Kirana Postpaid 98` · `+60 12-000 4411` · `KM-30004411`, owner Tan Mei Ling with the same NRIC `950611-19-5084` as Mei Ling.
    - `Kirana Postpaid 68` · `+60 16-000 5521` · `KM-30005521`, owner Ahmad Faizal bin Hassan with NRIC `870214-18-6621`.
    - One more account with a passport on file, so passport search has a hit.
  - `topics`: `Bill Query`, `Network`, `Roaming`, `Plan Change`, `Other`. Each has:
    - `keywords`, for the Airis topic suggestion;
    - `briefNow`, such as `"{topic} on {account}"`;
    - `briefNext`, used while checks are not done, such as `Verify, then check the bill`;
    - an optional `articleId`. Bill Query uses a new approved knowledge article, "Reading Your Postpaid Bill", seeded where the other articles are.
  - `verifyQuestion`: the Airis question for an added inquiry, with `{account}` and `{phone}` placeholders.
  - `authorisation`: the request note and the approved note, with placeholders.
  - `simulatorAnswers`: the 3 tokens the simulated customer sends.
- Validation in `packages/scenarios` covers every new field:
  - phones use a 000 block;
  - NRICs use 18, 19 or 20;
  - passports match `^[A-Z]0000\d{4}$`;
  - emails end with `@example.com`;
  - account numbers match `^KM-\d{8}$`;
  - topic `articleId`s exist.

### Inquiries (new table `chat_inquiries`, schema.ts and ddl.ts)
- `id` (`{chatId}-{number}`), `chat_id`, `number` (2 and up; unique with `chat_id`), `customer_id` (a customers row), `topic`, `relation` (`same_owner` | `third_party`).
- `source_message_id` (nullable), `verify_requested`, `verify_passed` (0 to 3), `verified`, `authorisation` (`not_needed` | `requested` | `granted`), `created_at`, `created_by`.
- Inquiry 1 is not stored. It is read from `chats` (customer, `verified`, verification state) and the scenario's `inquiryTopic`, so today's behaviour does not change.
- The selected inquiry is `activeInquiry` in the chat's state JSON (default 1).

## 3. Contracts (packages/contracts, zod, before any use)

- `SearchType`: `any`, `phone`, `account_no`, `nric`, `passport`, `email`, `ticket`.
- `Inquiry`:
  - `number`, `topic`, `accountName`, `accountNoMasked`, `nameMasked`, `nricMasked`, `phoneMasked`;
  - `relation` (`primary` | `same_owner` | `third_party`);
  - `verified`, `verifyPassed`, `of` (3), `verifyRequested`;
  - `authorisation` (`not_needed` | `requested` | `granted`);
  - `sourceMessageId` (nullable).
- `ChatDetail` gains `inquiries: Inquiry[]` (inquiry 1 first) and `activeInquiry: number`.
- `ChatMessage` gains:
  - `inquiry: number | null`: which inquiry the message belongs to; null means the chat in general.
  - `accountHint: { query, type } | null`: set on a customer message that names a phone, account number, NRIC, passport, email or ticket number that belongs to no inquiry in this chat yet, and is not the source of an inquiry. `query` is the text as the customer wrote it. Computed by the API.
- `POST /v1/chats/{id}/accounts/search`:
  - Body: `{ query (3 to 64 chars), type: SearchType, messageId? }`.
  - Response: `{ type, detectedType, matches: AccountMatch[] }`.
  - `AccountMatch`: `ref` (opaque, valid 10 minutes, only from a search), `accountName`, `accountNoMasked`, `phoneMasked`, `nameMasked`, `relation` (`same_owner` | `third_party` | `in_this_chat`), `inquiryNumber` (when `in_this_chat`), `suggestedTopic` (from the topic keywords, applied to the `messageId` text or else the latest customer message).
  - Exact match only, at most 5 matches, and masked values only.
- `POST /v1/chats/{id}/inquiries`: body `{ ref, topic, messageId? }`. Adds the next inquiry, makes it active, tags `messageId` with its number, and returns `ChatDetail`.
- `POST /v1/chats/{id}/inquiries/active`: body `{ number }`. Selects the inquiry and returns the `AirisPanel`.
- `ChatAction` gains `request_authorisation` and an optional `inquiry` number:
  - `verify_identity` with `inquiry >= 2` asks that inquiry's checks.
  - On a third-party inquiry, `verify_identity` before authorisation is granted answers 409 `authorisation_required`.
- `RevealFieldBody` gains optional `inquiry` (default 1).
  - The response stays the same.
  - The rules hold per inquiry: 403 until that inquiry is verified (and authorised, for a third party), 3 seconds, one field at a time per chat, and only through `POST /v1/chats/{id}/reveal`.
- `AirisPanel` gains `inquiry`, which is null while inquiry 1 is active:
  - `{ number, title, topic, accountName, relation, steps: [{ id: "authorisation" | "checks", label, done }], passed, of, verified, authorisation, nextAction: "request_authorisation" | "verify_identity" | null }`.
  - `title` is, for example, `Inquiry 2 · Verify First`, `Inquiry 3 · Authorisation First` or `Inquiry 2 · Verified`.
  - While an added inquiry is active:
    - the brief's Now line uses the topic's `briefNow`;
    - its Next line uses `briefNext` until verified;
    - the recommended article is the topic's article;
    - no playbook is recommended.

## 4. Search rules (API only; React never works these out)

- **Detecting the type** when `type` is `any`:
  - `@` means email;
  - `DEMO-` and digits means ticket;
  - `KM-` and 8 digits means account number;
  - 6-2-4 digits with dashes means NRIC;
  - a letter and 8 digits means passport;
  - a leading `+`, `0` or `60` with 9 to 12 digits means phone;
  - 12 digits otherwise means NRIC;
  - anything else means `unknown`, with no matches.
- **Matching:**
  - Phones compare on the national number (strip spaces, dashes, `+`, a leading `60` or `0`).
  - NRICs compare without dashes.
  - Emails, passports and account numbers are compared case-blind.
  - A ticket matches the account of its customer.
- **Every search writes audit `chat.account_search`** with `{ type, detectedType, matches }`. It never writes the query.
- **Every add writes audit `chat.inquiry_added`** with `{ number, relation, topic, customerId }`.
- Selecting writes `chat.inquiry_selected`.

## 5. Verification and authorisation for added inquiries

- `verify_identity` for inquiry n:
  - Airis posts the YAML `verifyQuestion` to the customer, tagged as sent for the agent, with `inquiry: n`.
  - It sets `verify_requested` and audits `chat.action.verify_identity` with `inquiry`.
- Token answers (`[answer:...]`) count toward the most recently requested inquiry that is not verified yet; inquiry 1 counts as today when it is the one waiting. They are tagged with that inquiry's number. At 3 of 3:
  - the inquiry is verified;
  - audit `airis.inquiry_verified` with `{ number, passed: 3, of: 3, method: "airis", values: "tokens only" }`;
  - a bus event fires.
- `request_authorisation` (third party only):
  - Airis adds an internal note to the thread, not sent to the customer: authorisation requested from the account holder at the masked number (simulated).
  - It sets `authorisation: requested` and audits `chat.inquiry_authorisation_requested`.
- **The simulator** (Simulator mode only, never a real message) approves after a short pause through a simulator-only route:
  - The route sets `granted`, adds the approved note and audits `inquiry.authorisation_granted` with method `simulated_holder_approval`.
  - It answers 403 when Live Production is on, like the other simulator controls.
- **The simulator also answers the checks** of an added inquiry with `simulatorAnswers`, one per pause, as the free-text mode does for inquiry 1.
- **Presenter control** in **More Chat Actions**: **Customer Asks About Another Account (Demo)**.
  - Enabled only when the scenario has `anotherAccount` and the chat is live.
  - It makes the simulated customer send that text through the same inbound path as the other simulated messages.

## 6. Web (apps/web; calls only the API)

- **Inquiry bar**, one slim line under the chat header:
  - `Inquiries` label, then one chip per inquiry: number circle, topic (bold), short account name (muted), then a green tick when verified, or an amber `Verify` or `Authorise` pill.
  - The selected chip has a purple border on light purple.
  - Then a dashed **Add Inquiry** button.
  - Clicking a chip selects it through the API.
- **Header:** the Verified / Not Verified header pill goes; the chips carry it.
- **Customer Details · Protected:** one closed line with the selected inquiry's account name and status pill. When opened, it shows that inquiry's fields, with reveal passing the inquiry number.
- **Find an Account panel:** slides over the Airis column with the same size; the chat stays in view.
  - Title **Find an Account**, caption "Add it to this chat as a new inquiry", close button.
  - One search box, then type chips: **Any**, **Phone**, **Account No.**, **NRIC**, **Passport**, **Email**, **Ticket No.** The API's `detectedType` highlights a chip, with the caption "Looks like a phone number, so Airis picked Phone. Tap another type to change it."
  - Result heading `1 Match` / `No Match`, with a short sentence-case line for no match.
  - Match card:
    - account name and a relation pill (**Same Owner** info, **Different Owner** amber, **Already in This Chat** neutral);
    - masked line;
    - **What Is It About?** topic chips with the suggestion selected, and the caption "Airis picked Bill Query from her message";
    - button **Add as Inquiry N**.
    - A third-party card adds: "Different owner: the account holder must authorise before anything is shared."
  - Footer with a lock: "Exact matches only. Details stay masked until the customer passes the checks for that account. Every search is audited."
- **Airis hint** under a customer message with `accountHint`: "Airis: another account mentioned" with a **Look Up** button. It opens the panel with the query filled in and the search run, passing `messageId`.
- **Message tag:** a small `Inquiry N` tag beside the sender name on messages with `inquiry >= 2`.
- **Airis column:** while an added inquiry is active and not finished, its card sits at the top:
  - the title, for example **Inquiry 2 · Verify First**, with an `n of 3` pill;
  - the step list with circles or ticks;
  - the `nextAction` button: **Request Authorisation** or **Verify Identity**.
- **Copy:** titles, buttons, chips, tabs and headings in Title Case; captions and notes in sentence case starting with a capital. Pastel status colours. Red is not used for any of this.

## 7. Tests

- **API (vitest):**
  - detection and matching for each type, including no match and `unknown`;
  - the audit never holds the query;
  - expired or forged `ref` answers 400 or 404;
  - add, select and tagging;
  - per-inquiry 403 on reveal, then 200 after checks;
  - third party: 409 on verify before authorisation, then authorisation, checks and reveal;
  - token answers count toward the right inquiry;
  - inquiry 1 behaviour unchanged;
  - Live Production blocks the simulator routes;
  - scenario validation for the new fields.
- **e2e:** Mei Ling's same-owner flow from the presenter control to a revealed field on inquiry 2, and Nadia's third-party flow through authorisation. Screenshots go to `<E2E_OUT_DIR>/inquiries/`.

## 8. API decisions (where the spec left a gap)

- `messages` gets a nullable `inquiry` column (the spec needs a stored tag). Added inquiries read `chat_inquiries`; the chat state JSON also holds `activeInquiry` and `verifyOrder` (the order checks were requested in, which decides where a token answer counts).
- A third-party inquiry starts with `authorisation: "not_needed"` until it is requested (the enum has no "needed" value). `relation`, the panel `steps` and `nextAction` carry the meaning, so React does not derive it.
- A forged, expired or other-chat `ref` answers 404. An unknown `topic` answers 400, a second add of the same account 409, and a chat holds at most 5 added inquiries.
- Token answers for inquiry 1 are tagged `inquiry: 1` only once the chat has an added inquiry; before that they stay untagged, as today.
- Internal notes are Airis messages whose tag does not start with "Airis to Customer", so they never change who is waited on, and write no WhatsApp service-message row.
- Verify questions for an added inquiry are customer-facing: tag `Airis to Customer · Verify Identity, Sent for {agent}`, with `inquiry: n`.
- Simulator-only routes (403 in Live Production, like Customer Goes Quiet): `POST /v1/simulator/chats/{id}/another-account` (presenter control, sends the scenario line through the webhook), `GET /v1/simulator/chats/{id}/inquiry-turn` (what the simulated customer does next: `answer`, `authorise` or `none`) and `POST /v1/simulator/chats/{id}/inquiries/{n}/authorise` (audits `inquiry.authorisation_granted`).
- The simulated approval and token answers are driven by the simulator process, after its normal reply pause.
- Directory accounts are `customers` rows (the seed now holds 10). Topics in `accounts.yaml` also carry `briefDone`, the Next line once the inquiry is verified. "Reading Your Postpaid Bill" is KB-3402.
- Reveal still covers name, NRIC and phone only. Passports and emails are searchable but never revealed.
