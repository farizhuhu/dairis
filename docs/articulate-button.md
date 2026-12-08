# Articulate: Rewrite a Reply on Demand

Source: the demo owner's request of 8 Dec 2026. The agent asked for one button that tweaks a reply:
- translate between English, Bahasa Malaysia and Mandarin;
- set the tone: Empathetic, Supportive or Assertive;
- write at the customer's level of understanding, for example Non-Technical.

It works in both worlds: Simulator mode (Kirana Mobile) and Live mode (Sutera Pay).

This extends Articulator AI (`docs/articulator.md`). The strip, the reader card, the hints and the counts there do not change. The Articulator AI strip appears only when Airis flags a draft. The Articulate button is always there while the agent can type.

All data is simulated. Contracts first (`packages/contracts`). Every word, tone line and translation the rules use lives in YAML. No business logic in React. There is no DB schema change: state goes in `chats.state.articulator`, records go in `audit_events`.

## 1. What the agent sees

1. **Articulate button**, beside Send. It is secondary, with the Airis sparkle. It is enabled when the reply box holds text and the chat is open and assigned.
2. **Articulate panel**, just above the reply box, when the button is clicked. While it is open the Articulator AI strip is hidden.
   - Title row: "Articulate" and the line "Rewrite this reply for Mei Ling." On the right, **Close**.
   - Three rows of chips, one choice each:
     - **Language**: English, Bahasa Malaysia, Mandarin
     - **Tone**: Empathetic, Supportive, Assertive
     - **Level**: Non-Technical, Everyday, Technical
   - Airis picks the first choices for this customer (section 3). The agent can change any of them.
   - A hint line for the chosen tone and level, for example "Empathetic: says sorry first and shows Mei Ling you understand. Non-Technical: plain words only, short sentences."
   - The rewrite in a white box headed "Suggested · Mandarin · Empathetic · Non-Technical", with **Use This Version** (primary) and **Keep Mine** (secondary).
   - While the rewrite is being written the box reads "Writing the new version."
   - When the offline rules cannot translate the text, the box shows the note "Offline mode translates the demo lines only. Turn on the AI model to translate any message." and only Keep Mine.
3. **Use This Version** puts the rewrite in the reply box and closes the panel. The next Send carries `articulated: { style: "articulate" }`, and the bubble is tagged "Adjusted by Articulator AI", as for the strip's versions.
4. **Keep Mine** closes the panel. It is audited `articulator.version_kept`, as today.
5. Editing the reply box closes the panel: a rewrite belongs to the text it was made from.
6. **Quality and ROI**: the Articulator AI card gains a tile, "Articulate Requests".

**Copy.** Titles, chips and buttons are in Title Case. The hint, the notes and the line under the title are in sentence case, starting with a capital. No text uses a pronoun for the customer: it uses the reader name ("Mei Ling", or "the Customer" when the name is masked).

## 2. Data (YAML)

### `packages/scenarios/data/articulate.yaml` (new; validated by `packages/scenarios`)

- `languages`: `en` English, `bm` Bahasa Malaysia, `zh` Mandarin. Each has a label, the name the model is given, and `markers` (words that show a draft is in that language; Mandarin is found by its characters).
- `tones`: `empathetic`, `supportive`, `assertive`. Each has a label, a hint with `{name}`, a guide line for the model and, per language, an `open` and a `close` line with `{name}` (either may be empty).
  - `assertive` also has `hedges` per language, which the rules remove ("I think", "maybe", "just").
- `levels`: `very_simple` (Non-Technical), `everyday` (Everyday), `technical` (Technical). Each has a label, a hint and a guide line for the model.
  - Non-Technical: plain words only, short sentences.
  - Everyday: each tech word is kept once, with plain words in brackets.
  - Technical: tech terms kept as written.
- `toneForMood`: the first tone by the chat's emotion. Angry, Frustrated and Disappointed give Empathetic. Concerned gives Supportive. The default is Supportive.
- `levelForReader`: the first level by the reader's level (`very_simple`, `everyday`, `technical` map to themselves).
- `glossary`: the Bahasa Malaysia and Mandarin plain words for every term in `articulator.yaml`'s glossary (the English ones stay there).
- `sorryWords`: words that already say sorry in each language, so Empathetic adds no second sorry.
- `lines`: whole texts with a version per level, for the presenter draft. Each has `id` and `technical`, `everyday` and `very_simple`, each with `en`, `bm` and `zh`.
- `sentences`: the phrase book. Each entry is one sentence with `en`, `bm` and `zh`. It covers every scripted agent line, suggested reply, rewrite and Explain Simply text in the Simulator scenarios, and every `agentAnswer` in `kb-sutera-pay.yaml`, so the offline demo works in both worlds.
- `copy`: the line under the title, the label and hint templates, and the offline note. The button, chip-row and "Writing the new version." labels are interface text, kept in the web app like "Send".

**Validation**
- Every language, tone and level is present, with all three languages.
- Every glossary term in `articulator.yaml` has `bm` and `zh` plain words.
- Every scripted agent sentence and every `agentAnswer` sentence is in `sentences` (in English), so nothing in the demo falls back to the offline note.
- Mei Ling's `demoDraft` is the `technical.en` of a line.

## 3. Choices Airis makes first

- **Language**: the reader's language from the reader profile (English, Bahasa Malaysia or Mandarin). Any other language gives English.
- **Tone**: `toneForMood` for the chat's emotion.
- **Level**: `levelForReader` for the reader's level, so a reader lowered to Very simple gets Non-Technical.
- A chat with no reader (no scenario) gets English, Supportive and Everyday, and the name "the Customer".

## 4. API

### `POST /v1/chats/:id/articulator/articulate`

Body: `{ text, language?, tone?, level? }`. A missing choice takes Airis's first choice. 409 when the chat has no agent or has ended, as for the draft check. A chat of the other world is 404, as for every chat route.

Response:

```
{ chatId, draftHash,
  options: { language, tone, level },      // what was applied
  defaults: { language, tone, level },     // Airis's first choices for this reader
  choices: { language: [{ id, label }], tone: [{ id, label }], level: [{ id, label }] },
  from: "en" | "bm" | "zh",                // the draft's language, by the rules
  label,                                   // "Mandarin · Empathetic · Non-Technical"
  title,                                   // "Rewrite this reply for Mei Ling."
  hint,                                    // the tone and level hint line
  text: string | null,                     // the rewrite, or null when it cannot be made
  note: string | null,                     // why text is null
  by: "model" | "rules" }
```

- **Who writes it.** The chat's own provider decides: `AI_PROVIDER` for Simulator chats, `AI_PROVIDER_LIVE` for Live chats.
  - A real provider: the new AI task `articulate_custom`, metered and audited like every AI task. The draft is redacted first. A failed or empty answer (confidence 0) falls back to the rules.
  - The Mock provider, or offline: the rules of section 5. No model call and no `ai_usage` row.
- **Cache.** A result is kept in `chats.state.articulator.custom`, keyed by draft hash and the three choices, last 20. A repeat request is served from it and recorded as a cache hit (`ai.cache_hit`) when a model wrote it.
- **Offered.** A text that is returned is added to `chats.state.articulator.offered` with style `articulate` and its choices, so a send is recognised.
- **Audit.** Every request writes `articulator.articulated { language, tone, level, by, translated, draftHash }`. Never the text.

### Sending

- `ArticulatedSend.style` gains `articulate`.
- A sent text that matches an offered Articulate text is tagged "Adjusted by Articulator AI" and audited `articulator.version_used { style: "articulate", draftHash, language, tone, level }`.
- Anything else is a normal reply, as today. The Airis message check still runs on every send, so a rewrite of a blocked promise is still blocked.

### The draft check

- An offered Articulate text in the reply box reads as easy in the Articulator AI strip, like an Explain Simply text: Airis does not flag words it chose.
- The strip's own versions now use the chat's provider too, so Live chats get model versions when `AI_PROVIDER_LIVE` is a real provider.

### Quality and ROI

`GET /v1/quality/articulator` gains `articulated`: today's count of `articulator.articulated`.

## 5. The offline rules

1. **The draft's language.** Han characters give Mandarin. Two or more Bahasa Malaysia markers give Bahasa Malaysia. Otherwise English.
2. **Strip the tone lines.** A known `open` or `close` line of any tone and language, or an Articulator AI warm opener, at the start or end of the draft is removed first. So a text can be rewritten again.
3. **Find the text.**
   - A whole `lines` entry, in any language and level: the target is that line's text for the chosen level and language.
   - Otherwise, sentence by sentence in `sentences`, in any language: the target is each sentence in the chosen language. Then the level rule applies.
   - Otherwise, when the chosen language is the draft's language: the draft itself, then the level rule.
   - Otherwise there is no text, and the note says so.
4. **The level rule.**
   - Non-Technical: every glossary term becomes its plain words in that language. A long sentence is split at ", so " or "; ".
   - Everyday: the first use of each term is kept, with its plain words in brackets: "ONT (the white fibre box)", "ONT（白色光纤盒）".
   - Technical: as written.
5. **The tone.**
   - Assertive removes its hedges first.
   - The tone's `open` line goes in front and its `close` line at the end, in the chosen language.
   - Empathetic adds no `open` line when the text already says sorry.
   - A masked reader has no name, so the name and its comma go.
6. Sentences are joined with a space, and Mandarin with none.

## 6. The model task `articulate_custom`

- Input: the redacted draft, the reader (name, language, mood), the target language name, the tone and level with their guide lines, and the glossary terms in the draft with their plain words in the target language.
- Output: `{ text }`.
- The prompt: rewrite the agent's draft in the target language, tone and level, for WhatsApp. Keep every time, date, amount and promise exactly. Never invent a promise or a fact. Mandarin is Simplified Chinese as used in Malaysia. Refer to the customer by the reader name or "you", never by a pronoun.
- In Live it gets the Sutera Pay world prompt, like every task.

## 7. Tests

- **Scenarios:** `articulate.yaml` validates, and the coverage rules of section 2 hold.
- **Unit (API):**
  - language detection;
  - first choices by mood and reader level, and the masked name;
  - every one of the 27 choices for Mei Ling's demo draft gives a text in the chosen language, with the tone line once;
  - the level rule in all three languages, and the hedges;
  - a phrase-book sentence is translated, and an unknown sentence gives the offline note;
  - stripping a tone line, so a rewrite can be rewritten;
  - no pronoun for the customer;
  - the route audits `articulator.articulated`, and sending the rewrite gives the tag and `articulator.version_used` with style `articulate`;
  - the strip reads an offered Articulate text as easy;
  - the Mock makes no AI call;
  - a fake real provider: its text is used and metered, a repeat is a cache hit, and a failed answer falls back to the rules;
  - a Live chat uses the live provider;
  - the quality count.
- **e2e:** `tests/e2e/18-articulate.spec.ts`, on its own stack with Live switched on (api 4031, sim 4131, web 5194).
  1. Simulator: Mei Ling's technical draft, then Articulate shows the first choices.
  2. Mandarin, Empathetic and Non-Technical give the Mandarin rewrite. Use This Version, then Send gives the "Adjusted by Articulator AI" tag.
  3. Bahasa Malaysia and Assertive change the rewrite. Keep Mine closes the panel.
  4. Quality and ROI shows Articulate Requests.
  5. Live: sign in, go Available, open a customer, put a Sutera Pay answer in the reply box, and Articulate it into Bahasa Malaysia.
  6. Nothing leaves the machine, and the page throws no errors. Screenshots (1366 x 768, scale 2) go to `<E2E_OUT_DIR>/articulate/`.
