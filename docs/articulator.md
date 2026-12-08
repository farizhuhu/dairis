# Articulator AI: Writing for the Customer

Source: the demo owner's request of 8 Dec 2026, approved from the mock-up the same day:
- Airis coaches how the agent writes, matched to how this customer reads.
- It learns from the customer's next reply.

The decisions:
- Airis checks each draft as the agent types.
- The chips are Simpler, Warmer, Shorter and Bahasa Malaysia.
- The reader card sits at the top of the Airis column.

The always-available **Articulate** button (translate, tone and level on demand, in Simulator and Live) is specified in `docs/articulate-button.md`.

"Articulator AI" is already the name of the blocked-message rewrite ("Articulator AI Rewrite", tag "Articulator AI · Passed by Airis"). This feature extends it, and that rewrite does not change.

All data is simulated. Contracts first (`packages/contracts`). The wording, word lists and demo lines live in YAML. No business logic in React. There is no DB schema change: state goes in `chats.state`, records go in `audit_events`.

## 1. What the agent sees

1. **Articulator AI strip**, just above the reply box. It is driven only by the draft check.
   - **Easy**: one slim row.
     - A green "Easy for Mei Ling" pill and the note "Plain words, short and warm. Matches how Mei Ling writes."
   - **A Bit Technical** or **Hard to Follow**: the full strip, with
     - an amber or pink pill, "A Bit Technical for Mei Ling" or "Hard to Follow for Mei Ling";
     - the chips **Simpler**, **Warmer**, **Shorter** and **Bahasa Malaysia**, only those with a version, with the recommended chip selected;
     - a note naming the hard words, each with an amber dotted underline;
     - the selected version in a white box headed "Suggested · Simpler";
     - the buttons **Use This Version** (primary) and **Keep Mine** (secondary).
   - Use This Version puts the version in the reply box, and the strip then turns Easy.
   - Keep Mine hides the strip for that draft text.
   - The strip shows nothing for an empty draft, a closed chat, or a chat with no reader.
2. **"How Mei Ling Reads" card**, at the top of the Airis column above the inquiry card and the Agent Brief.
   - Title row: "From N messages" on the right.
   - Rows:
     - Words, for example "Everyday · No tech terms". After a lowering it reads "Very simple ·", followed by an amber "Lowered 6:41" pill.
     - Length, for example "Short · One step at a time".
     - Mood, for example "Frustrated · Start with a sorry". Leave this row out when there is no emotion.
     - Language.
   - After a lowering, an amber note: "Mei Ling asked “Sorry, what is an ONT?”, so Airis now flags any tech word."
   - Footer: "Replies Understood", with a pill "2 of 2" (green when all are understood, amber otherwise). Leave the footer out when no reply has a verdict.
3. **In the thread.**
   - An agent bubble with a verdict shows a pill beside its time: green "Understood" with a check, or amber "Not Understood".
   - A sent version is tagged "Adjusted by Articulator AI", so the bubble reads "Chiew · Adjusted by Articulator AI".
   - A customer message that shows confusion gets an Airis hint under it, in the "Airis Hint" style.
     - The hint reads: "Airis: Mei Ling didn’t follow “ONT”".
     - Its button is **Explain Simply**, which puts the explain text in the reply box.
4. **Presenter control**, Simulator mode only: "Agent Types a Technical Reply (Demo)" in More Chat Actions.
   - It puts the scenario's `demoDraft` in the reply box.
   - It is offered only when the chat has one.
5. **Quality and ROI**: an "Articulator AI" card on the Coverage and ROI tab. It shows today's counts:
   - Drafts Flagged
   - Versions Used
   - Kept as Written
   - Replies Understood
   - Replies Not Understood
   - Explained Simply

**Names.**
- The reader name is the customer's displayed name without its last initial: "Mei Ling T." gives "Mei Ling".
- A masked name (any "•") gives "the Customer", as in "How the Customer Reads" and "Easy for the Customer".
- The API computes the name. It never reveals a masked field.

**Pronouns.**
- No generated text uses a pronoun for the customer. Write the reader name instead.
- Write "Hard words may confuse Mei Ling", not "may confuse her".

**Copy.**
- Titles, pills, chips and buttons are in Title Case.
- Notes are sentence case, starting with a capital.

## 2. Data (YAML)

### `packages/scenarios/data/articulator.yaml` (new; validated by `packages/scenarios`)

- `levels`: `very_simple`, `everyday`, `technical` (low to high), each with a label and advice:
  - Very simple · No tech words at all
  - Everyday · No tech terms
  - Technical · Tech terms are fine
- `lengthBands`: by the average word count of the customer's messages.
  - ≤ 12: Short · One step at a time
  - ≤ 30: Medium · Two or three steps
  - Otherwise: Detailed · Full detail is fine
- `moodAdvice`, one line per emotion used in the scenarios:

  | Emotion | Advice |
  |---|---|
  | Angry | Stay calm and say sorry first |
  | Frustrated | Start with a sorry |
  | Concerned | Reassure first |
  | Neutral | Keep it friendly |
  | Pleased | Keep it warm |
  | Reassured | Keep it warm |
  | Satisfied | Keep it warm |

- `glossary`: about 20 telco terms, each with plain words. Matching is case-insensitive and on whole words.

  | Term | Plain words |
  |---|---|
  | ONT | the white fibre box |
  | OLT | our fibre exchange |
  | optical attenuation | a weak fibre signal |
  | FTTH | fibre |
  | field engineer | technician |
  | PPPoE | your internet login |
  | SSID | WiFi name |
  | 5 GHz | the WiFi name ending in -5G |
  | APN | your phone’s internet setting |
  | Mbps | internet speed |
  | latency | delay |
  | throttled | slowed down |
  | FUP | fair usage limit |
  | MNP | number transfer |
  | MSISDN | your mobile number |
  | PLMN | the partner network |
  | firmware | the box’s software |
  | DNS | the internet address setting |
  | provisioning | setting up |
  | port-out | moving your number out |

- `confusionPhrases`: huh, what is, what’s, what does, what do you mean, don’t understand, dont understand, not sure what, sorry what, apa itu, apa maksud, tak faham, maksudnya.
- `understoodPhrases`: ok, okay, got it, done, found it, thanks, thank you, works, noted, faham, dah, baik, finally.
- `warmOpeners`: by emotion, with `{name}`. "Sorry about this, {name}." for Angry and Frustrated; "Thanks for waiting, {name}." otherwise.
- `fillers`, which Shorter removes: "please be informed that", "kindly note that", "I would like to inform you that", "for your information,".
- `fit`:
  - `hardAt: 2`: this many hard words or more makes the draft Hard to Follow.
  - `longSentenceWords: 25`: a draft whose average sentence is longer is long.

### Per scenario: an optional `articulator:` block in `chat-*.yaml`

Mei Ling's block:

```yaml
articulator:
  reader: { words: everyday, language: English }
  demoDraft: "The OLT shows high optical attenuation on your ONT at peak hours, so I’ve raised an FTTH fault and booked a field engineer for tomorrow, 10 am to 12 pm."
  versions:              # used when the draft equals demoDraft (spaces and quote marks normalised)
    simpler: "Sorry about this, Mei Ling. Our test shows your fibre signal gets weak every evening, so restarting won’t help. I’ve booked a technician for tomorrow, 10 am to 12 pm."
    warmer: "Sorry about this, Mei Ling. The OLT shows high optical attenuation on your ONT at peak hours, so I’ve raised an FTTH fault and booked a field engineer for tomorrow, 10 am to 12 pm."
    shorter: "Your fibre signal drops every evening. A technician is booked for tomorrow, 10 am to 12 pm."
    bm: "Maaf atas kesulitan ini, Mei Ling. Ujian kami menunjukkan isyarat fiber anda lemah setiap petang, jadi mulakan semula tidak akan membantu. Saya telah menempah juruteknik untuk esok, 10 pagi hingga 12 tengah hari."
  confusion:             # the simulated customer's reaction, once per chat, to an agent message using one of these terms
    terms: [ONT, OLT, optical attenuation, FTTH]
    reply: "Sorry, what is an ONT? I don’t understand."
    explain: "Sorry, my mistake, Mei Ling. The ONT is the white fibre box where your internet comes in. Our test shows its signal gets weak every evening, so I’ve booked a technician for tomorrow, 10 am to 12 pm."
```

Rules for the block:
- It is optional. A chat without it still gets the reader card and the draft check, from the defaults: words `everyday`, and the language from the handover summary's "Language:" line, else English.
- Validation:
  - `versions` texts differ from `demoDraft` and from each other.
  - `confusion.terms` appear in `demoDraft`.
  - `confusion.reply` matches a confusion phrase.

## 3. API

### Reader profile: `AirisPanel.reader` (nullable)

```
{ name,
  words: { level, label, advice, lowered: { at, quote, note } | null },
  length: { label, advice },
  mood: { label, advice } | null,
  language,
  fromMessages,
  understood: { yes, of } }
```

- `fromMessages` counts the customer's messages, leaving out identity answers (`[Answer: …]`).
- `length` comes from the average word count of those messages.
- `mood` comes from `chats.emotion`.
- `words.level` is the scenario's `reader.words` (or `everyday`), lowered one step for each lowering recorded in state. It never goes below `very_simple`.
- `understood.of` is the number of agent messages with a verdict. `yes` is the number understood.

### Draft check: the existing `POST /v1/chats/:id/messages/check` gains `articulator` (nullable)

While the agent types, the strip reads the same block from `POST /v1/chats/:id/messages/advise`, which uses the rules only and never calls a model (typing must not cost tokens). The real provider's rewrites are asked only by the full check.

```
{ fit: "easy" | "bit_technical" | "hard",
  label,
  hardWords: string[],
  note,
  versions: { style: "simpler" | "warmer" | "shorter" | "bm", text }[],
  recommended: style | null }
```

- **Hard words** are the glossary terms in the draft, as written there. At level `technical` none count.
- **Fit:**
  - `hard` at `hardAt` hard words or more;
  - `bit_technical` with 1 hard word, or when the draft is long;
  - `easy` otherwise.
- **Notes:**
  - Hard words: "“ONT” and “PPPoE” may confuse Mei Ling. Mei Ling writes in everyday words and is frustrated, so start with a sorry." (Leave out the mood clause when it does not apply.)
  - Long only: "Long sentences are hard to follow on WhatsApp. Try two short ones."
  - Easy: "Plain words, short and warm. Matches how Mei Ling writes."
- **Versions** (no model call in Mock mode):
  - When the draft equals the scenario's `demoDraft`, use its canned `versions`.
  - Otherwise, by rule:
    - **simpler**: replace each glossary term with its plain words. Split sentences over 20 words at ", so " or "; ". Add the warm opener when the mood advice says sorry and the draft has no "sorry" or "maaf".
    - **warmer**: the opener plus the draft, unless it already opens warmly.
    - **shorter**: the first two sentences of a longer draft, or the draft with its fillers removed. Leave it out when nothing changes.
    - **bm**: canned only.
  - Leave out any version equal to the draft.
- **recommended**:
  - simpler when there are hard words;
  - else shorter when the draft is long;
  - else warmer when the mood advice says sorry and the draft lacks one;
  - else null.
- **When fit is easy**, `versions` is `[]` and `recommended` is null.
- **Real provider.** A new AI task `articulate` (JSON schema, metered like `message_check`) gives the versions for drafts with no canned match. The result is cached by analysis version and draft hash, like LM4. With the Mock provider or offline, the rules above apply. The model key stays in the API.
- **State.** The API keeps the texts it offered in `chats.state.articulator.offered`, the last 10 hashes, so a send can be recognised.

### Sending: `POST /v1/chats/:id/messages` gains optional `articulated: { style: "simpler" | "warmer" | "shorter" | "bm" | "explain" }`

- When the text matches an offered text, or the current explain text, the message tag is "Adjusted by Articulator AI". The agent name is added in front, as today.
- A merged consolidation delivery keeps its "N Replies Sent as 1" tag.
- Audit `articulator.version_used { style }`.
- A non-matching text is sent as a normal reply, with no tag and no audit.

### Keep Mine: `POST /v1/chats/:id/articulator/keep { draftHash }`

- Records the choice in state.
- Audits `articulator.version_kept`.
- Returns `{ ok: true }`.

### Feedback, on each customer message (rule-based, no model call)

Take the last agent message before the customer message (`sender = agent`; Airis messages do not count). Skip when there is none, when it already has a verdict, or when the customer message is an identity answer.

- **Confusion phrase:**
  - The verdict is `not_understood`.
  - Lower the level one step and record `{ at, from, to, quote }`. The quote is the first 80 characters of the customer message.
  - Attach a hint to the customer message: `{ term, text: "Airis: Mei Ling didn’t follow “ONT”", explain }`.
    - `term` is a glossary term from the agent message that the customer message names. Failing that, the first glossary term in the agent message. Failing that, null, and the text reads "didn’t follow the last reply".
    - `explain` is the scenario's `confusion.explain` when the term is one of its terms. Otherwise: "Sorry, my mistake. {Term} means {plain}." plus the rule-based simpler version of the agent message.
  - Audit `articulator.reply_not_understood` and `articulator.level_lowered`.
- **Understood phrase** (whole word, anywhere): the verdict is `understood`. Audit `articulator.reply_understood`.
- **Otherwise** there is no verdict.

The verdicts live in `chats.state.articulator.verdicts` (message id to verdict), and the hints in `.hints` (message id to hint).

### ChatDetail

- `messages[].readerVerdict`: `"understood" | "not_understood" | null`, on agent messages.
- `messages[].articulatorHint`: `{ term, text, explain } | null`, on customer messages.
- `articulatorDemoDraft`: `string | null`.

### Scenario flow: the confused customer (Mock and the simulator)

- In `postAgent`, at delivery: if the scenario has `articulator.confusion`, the chat has not been confused yet, and the text contains one of its terms, then
  - do not advance the step;
  - set `state.articulator.pendingConfusion = { messageId }`;
  - mark the chat confused once.
- `GET /v1/simulator/chats/:id/articulator-turn` returns `{ action: "confused", text }` while a confusion is pending, else `{ action: "none" }`. It changes nothing, mirroring `inquiry-turn`. In Live Production it returns 403.
- The simulator's `replyTo` asks it after `inquiryReply`. When the action is confused, it posts the text through the webhook and sends no scripted lines.
- The webhook clears the pending confusion when that customer message arrives.
- The agent's next message (the explanation) then advances the step as normal, and the scripted reply follows.
  - For Mei Ling that reply is "Finally. Thank you for not making me explain it all again.", which counts as understood.

### Quality and ROI: `GET /v1/quality/articulator`

- Returns today's counts from `audit_events`:

  | Count | Audit event |
  |---|---|
  | flagged | `articulator.draft_flagged` |
  | used | `articulator.version_used` |
  | kept | `articulator.version_kept` |
  | understood | `articulator.reply_understood` |
  | notUnderstood | `articulator.reply_not_understood` |
  | explained | `articulator.version_used` with style `explain` |

- The draft check writes `articulator.draft_flagged` the first time it flags a given draft hash.

## 4. Tests

- **Unit (API):**
  - glossary matching on whole words;
  - fit;
  - notes with no pronouns, checked by a test that rejects " her ", " she ", " his ", " he ", " him " and " their ";
  - reader name, including the masked case;
  - versions and recommended;
  - canned versions for the demo draft;
  - the feedback rules (confusion lowers the level once, understood, identity answers skipped);
  - the Mei Ling flow by inject:
    1. The demo draft checks as hard, with a canned simpler version.
    2. Sending it does not advance the step.
    3. `articulator-turn` gives the confused reply.
    4. Posting that reply gives `not_understood`, the hint with the explain text, and the level lowered to `very_simple`.
    5. Sending the explain text with `articulated` gives the "Adjusted by Articulator AI" tag, and the step advances.
    6. The scripted reply makes it understood.
    7. Every audit is written.
  - Mock mode makes no AI call for any of this.
  - The 403 in Live Production.
- **Scenarios:** `articulator.yaml` and the per-scenario blocks validate.
- **e2e:** `tests/e2e/13-articulator.spec.ts`, on its own stack (copy `moods-stack.ts` with new ports). People click only what the UI offers. Screenshots at 1366 × 768 at scale 2 go to `<E2E_OUT_DIR>/articulator/`.
  1. Mei Ling's card reads "How Mei Ling Reads", with Words "Everyday" and Mood "Frustrated".
  2. The presenter control fills the demo draft. The strip shows "Hard to Follow for Mei Ling", with ONT, OLT, optical attenuation and FTTH flagged.
  3. Clicking chips switches the suggestion. Use This Version fills the reply box, and the strip turns Easy.
  4. Use the presenter control again, then Keep Mine and Send.
  5. The customer replies "Sorry, what is an ONT?". The agent bubble shows "Not Understood", the hint names "ONT", and the card shows Lowered and the note.
  6. Explain Simply, then Send. The tag reads "Adjusted by Articulator AI", and after the scripted reply the bubble shows "Understood".
  7. The card shows "Replies Understood 1 of 2".
  8. Quality and ROI shows the Articulator AI counts.
  9. Nothing leaves the machine, and the page throws no errors.

## 8. API decisions

Choices the API builder made where sections 1 to 4 left room. The web builder and the e2e spec should rely on these.

- **Draft hash.** `articulator` in the check response also carries `draftHash` (a short hash of the draft with spaces, quote marks and case normalised). Keep Mine sends it back as `{ draftHash }`.
- **Wording in YAML.** All words the API writes about a reader (pill labels, notes, hint and explain templates, the fallback name "the Customer", the tag "Adjusted by Articulator AI") are in a `copy:` block of `articulator.yaml`. `sorryWords` and `warmWords` there say when a draft already says sorry or opens warmly.
- **Reader name.** A masked displayed name gives "the Customer". Nadia ("N•••• A.") and Priya ("P•••• N.") are masked in the seed, so their cards read "How the Customer Reads"; Mei Ling reads by name.
- **Mood.** The mood row follows the chat's current emotion, which the scripted steps move (Mei Ling is Frustrated at the start, Neutral after "OK. It happens around 8 pm every night."). An emotion with no `moodAdvice` line (Disappointed, Happy) gives `mood: null`. The mood clause in a hard-words note appears only when the advice asks for a sorry or for reassurance.
- **Lowering.** A level is lowered only when it changes. A second confusion at `very_simple` still gets its verdict and hint, but records no lowering and writes no `articulator.level_lowered`. `reader.words.lowered.at` is an ISO time.
- **Lowered note quote.** State keeps the first 80 characters of the customer message. The note quotes only its first sentence, so it reads “Sorry, what is an ONT?” as in section 1.
- **Verdict counts.** The "OK." in Mei Ling's step 2 reply is an understood phrase, so the agent message before it is Understood. After the full flow the footer reads 2 of 3 (the first reply and the explanation understood, the technical draft not), not 1 of 2.
- **Where feedback runs.** In the engine's customer-message handler, for chats with an agent, on every customer message. Any customer message clears a pending confusion.
- **Tag.** "Adjusted by Articulator AI" replaces "Passed by Airis" and "Sent After Hold". Exception ("Sent Separately") and merged ("N Replies Sent as 1") deliveries keep their own tags. The tag needs the `articulated` field in the send body and a text that matches an offered version or the latest Explain Simply text; it is ignored together with `useRewrite`. The `version_used` audit carries `{ style, draftHash }`, written when the send passes the Airis check (also when the reply is held).
- **Recommended.** Only a style that has a version is recommended. A long draft with no `shorter` version (two sentences or fewer) falls back to `simpler`.
- **Rules.** `simpler` also absorbs an article before the term ("the OLT" becomes "our fibre exchange"). `shorter` for a draft of two sentences or fewer removes the fillers only.
- **Real provider.** The `articulate` model answer replaces the rule versions for drafts with no canned match. A failed or empty answer (confidence 0) falls back to the rules. Cached results are in `chats.state.articulator.cache`, keyed by analysis version and draft hash.
- **State.** `chats.state.articulator` holds `offered`, `flagged`, `kept`, `adjusted`, `verdicts`, `hints`, `lowered`, `confused`, `pendingConfusion` and `cache`. Hashes and ids only, no draft text.
- **Quality.** "Today" is the Malaysia day (UTC+8). `GET /v1/quality/articulator` returns `{ date, flagged, used, kept, understood, notUnderstood, explained }`.
- **No reader.** `articulator` in the check response is null, and `reader` in the panel is null, for a chat with no scenario.
