# Customer Mood, Inbox Order and Chat Reminders

The demo owner agreed this design on 7 Dec 2026. Simulated data only. Contracts: `packages/contracts` (`Emotion`, `ChatSummary` waiting fields,
`ChatTimingSettings`, `CloseChat` reason `no_response`, `SimulatorQuiet`, events `chat.reminder_sent` and `chat.waiting_changed`). Wording: `packages/scenarios/data/reminders.yaml`.

## 1. Customer mood (9 moods, animated)

- `Emotion` is now the 9-mood scale of the user's DAISY sentiment animations, in this order:
  `Angry, Frustrated, Disappointed, Concerned, Neutral, Reassured, Satisfied, Pleased, Happy`.
  The old values map as follows: Calm becomes Neutral, Positive becomes Pleased or as set per step, Concerned and Angry stay.
- **Scenario moods** (YAML `airis.emotion`):

  | Chat | Moods, in order |
  |---|---|
  | Nadia | Neutral → Concerned (price worry) → Pleased |
  | Mei Ling | Frustrated (third contact) → Neutral → Reassured |
  | Jason | Frustrated → Angry → Concerned → Angry |
  | Priya | Neutral → Satisfied |

- **Free text.** The mock's free-text heuristics and the real-provider prompt for `emotion` return the 9 values.
- **Assets.** `apps/web/src/brand/moods/` holds the 9 loops, the 72 transitions and 9 still frames (frame 1 of each loop, for reduced motion). It also holds `moods.json`, which gives each file's play length in ms.
  - The supplied files are kept unchanged in `brand/moods/`. Each is 200 × 135 and is sized by height only.
  - **See-through copies.** The demo owner asked on 8 Dec 2026 for the faces without their white background. `tools/clear-moods.py` writes copies to `apps/web/src/brand/moods-clear/`: animated WebP for the loops and transitions (same frames and timings), PNG for the stills, and a matching `moods.json`. Per frame it makes the near-white frame, card and shadow connected to the edge transparent, and softens the edge pixels so faces stay smooth on the dark inbox. The app uses only these copies. Re-run the tool if the supplied files change.
- **MoodAvatar** (chat header, replacing the initials circle; 64 px high):
  - It shows the current mood's loop.
  - When `emotion` changes for the open chat, it plays `transitions["Old>New"]` once (its `ms` from the manifest), then switches to the new loop.
  - Switching chats shows the new chat's loop with no transition.
  - Null emotion shows Neutral.
  - With `prefers-reduced-motion` it shows the still and swaps without a transition.
  - Alt text: `Customer mood: Concerned`. The mood pill beside it shows the same word.
- **Inbox rows** show the same MoodAvatar in place of the initials circle, with the same transition behaviour per chat. The demo owner asked for this on 7 Dec 2026. Since 8 Dec 2026 the face is 52 px high (30% bigger), sized by height only; the tile is 42 px wide (30% narrower than the earlier 59 px, asked for on 8 Dec 2026) and centred, so it cuts off only the see-through sides; in some animation frames up to 0.6 px of a soft edge. The face column is a fixed 48 px (tile plus border), so the text starts at the same place on every row.
  - On 8 Dec 2026 the demo owner asked for a new row layout. The mood pill is gone from inbox rows (the chat header pill stays), so the face carries the word in its alt text: `Customer mood: Concerned`.
  - Angry rows give the face tile the bold critical border, which blinks only while the admin blink setting is on, so the critical cue is not lost.
  - Layout: the face on the left with the wait timer centred under it; on the right the name and time, the last message, then one row with the channel pill and, right after it, the unread count badge; then the status line.
- **Pill tones** (pastel traffic light, text always shown):
  - Angry: critical. Bold, and blinking only when the admin blink setting is on, as today.
  - Frustrated: alert.
  - Disappointed and Concerned: watch.
  - Neutral: neutral.
  - Reassured, Satisfied, Pleased and Happy: ok.

## 2. Inbox: Waiting on Agent and Waiting on Customer

- **The API computes these fields on every chat summary:**
  - `waitingOn` is `agent` when the customer wrote last, and `customer` when the agent or Airis wrote last. It is null when the chat is ended or not assigned.
  - `waitingSince` is the time of that last message.
  - `lastCustomerAt` is the time of the customer's last message.
  - `waitLevel` applies only when `waitingOn` is agent. It is `overdue` at the alert time (default 2 min) or more, and `critical` at twice that. Otherwise it is `ok`.
  - `customerReplySec` is the customer's average reply time in this chat, in whole seconds (rounded up, never 0), over their last 3 replies. A reply is a customer message whose previous customer-facing message was from the agent or from Airis to Customer; its time is the gap between the two. A second customer message in a row is not a reply. It is null until there is a reply.
  - `reminders` is `{ sent, of, nextAt, closesAt }` while waiting on the customer and reminders are on; otherwise null. `closesAt` is set once the final reminder is sent.
- **Live updates.** The scheduler publishes `chat.waiting_changed { chatId, waitingOn, waitLevel }` when either changes. Open inboxes refetch `GET /v1/chats` on it and on `chat.reminder_sent`. The web shows the `0:42` and `Closes in 0:20` timers from the timestamps; it never works out a level itself.
- **Order** (`GET /v1/chats`):
  - Waiting on the agent comes first. Overdue chats stay on top so nobody is forgotten, and the customers who reply fastest come next:
    - critical first, then overdue, each with the longest waiting on top (`waitingSince` oldest first);
    - then the ok chats by `customerReplySec`, fastest first, with chats that have no reply yet last;
    - ties go to the newest `lastCustomerAt`, then to the chat created first in the database.
  - Waiting on the customer comes next, by `waitingSince` newest first.
  - Unassigned and ended chats come after, newest first, as today.
  - The web app keeps the API order inside each section. React does not sort.
- **No filter buttons.** The All, Waiting on Agent and Waiting on Customer filters were removed on 8 Dec 2026 at the demo owner's request; every chat shows in its section, and the turn arrow says whose turn it is.
- **Row layout** (asked for on 8 Dec 2026)
  - Top line, left to right: the turn arrow, the customer's name, the customer's average reply time in brackets, such as `(0:20)` (when `customerReplySec` is not null; m:ss under an hour, `(1 h 5 min)` from an hour on; hovering reads "Customer's average reply time over their last 3 replies"), then the clock time on the right. The name truncates with an ellipsis; the arrow, the reply time and the clock time never wrap or clip.
  - Clock time: `9:32 am` (12-hour, lower-case am/pm, no leading zero, Kuala Lumpur time), so it cannot be mistaken for the wait timer. It comes from the shared `timeLabel` helper in `screens/shared/load.ts`, which the "7 Dec, 10:20 am" labels use too. Message times in the chat thread are unchanged.
  - Bottom line: only on rows waiting on the customer once reminders have started, `Reminder 1 of 2 · Closes in 0:20`. Otherwise there is no bottom line.
  - The wait timer sits directly under the mood face, centred on it, and only for chats waiting on the agent:
    - ok: the `0:42` counter, ticking up from `waitingSince`.
    - Overdue: a compact pastel amber pill (12 px text) with the short text, such as `3 Min` or `47 Sec`, so it fits the 48 px face column.
    - Critical: a bold amber pill with the same text, blinking only when the blink setting is on.
    - The level is the API's `waitLevel`; React never works one out. Chats waiting on the customer show no timer under the face.
- **Turn arrows.** A small round icon (inline SVG, 18 px) chosen only by the API's `waitingOn`:
  - `agent`: a down arrow in purple on a light purple circle. `title` and `aria-label` read "Waiting on you".
  - `customer`: an up arrow in grey on a light grey circle. `title` and `aria-label` read "Waiting on customer".
  - null: no arrow. No green and no red.
  - Animation (CSS only, no timers): only the arrow glyph moves, the circle stays still, and nothing blinks. Down: the arrow glides down about 4 px while fading out, then restarts from the top, 1.5 s per cycle, ease-in-out, infinite. Up: the same movement upwards, 2.5 s per cycle.
  - The arrows are still under `prefers-reduced-motion: reduce`, and when the **Animate Turn Arrows** setting is off (they keep their direction and colour). The page root carries `data-turn-arrows="on|off"` and the animation rules key off it.
- **Setting: Animate Turn Arrows** (`turnArrowsAnimated`, default on). It sits next to Blinking Alerts in the header Settings menu, with the caption "Arrows beside each chat move to show whose turn it is." It is part of `GET` and `PUT /v1/settings` (`DisplaySettings`, `DisplaySettingsUpdate`); a change writes audit `settings.updated` with target `turnArrowsAnimated`, like blink.
- The demo owner asked for this on 8 Dec 2026.

- **Simulated reply speed.** Each chat YAML has `customer.replyPace` (`fast`, `normal` or `slow`, default `normal`). The simulator scales its reply wait by 0.5, 1.5 or 2.5, so with the default 1.5 to 3.5 s a fast customer (at most 1.75 s) always replies faster than a normal one (at least 2.25 s). Nadia and Jason are fast, Mei Ling is normal and Priya is slow.
- The demo owner asked for this on 8 Dec 2026.

## 3. Reminders and auto-close

**Settings** (`GET` and `PUT /v1/settings/chat-timing`). Every changed key writes audit `settings.updated`.

| Key | Default | Range |
|---|---|---|
| remindersEnabled | true | |
| firstReminderAfterMin | 3 | 0.5 to 60 |
| reminderCount | 2 | 0 to 3 |
| betweenRemindersMin | 3 | 0.5 to 60 |
| closeAfterFinalMin | 2 | 0.5 to 60 |
| agentWaitAlertMin | 2 | 0.5 to 60 |
| demoSpeed | true | |

- **Demo speed:** for chats where the presenter pressed **Customer Goes Quiet**, one setting minute passes in 10 seconds. With the defaults that is 30 s, 30 s, then 20 s. Every other chat runs in real minutes.
- **Overriding the default.** The env `CHAT_REMINDERS=off` makes `remindersEnabled` default to false. The e2e stacks and unit tests use it; the reminder tests turn reminders on themselves.

**The cycle** runs on an API scheduler that ticks every second (started in `server.ts` only). Tests call the tick directly with a given time.

- **Which chats.** Assigned chats that have not ended and are waiting on the customer, Pulse Check included.
- **Reminders.**
  - Reminder N is sent once silence reaches `firstReminderAfterMin` plus (N − 1) × `betweenRemindersMin`. Silence is measured from the last agent message, or from the Airis greeting if the agent has not written.
  - It is an Airis message to the customer, tagged `Airis to Customer · Reminder N of M, Sent for <agent first name>`.
  - It publishes `message.received` and `chat.reminder_sent { chatId, number, of }`, and writes audit `chat.reminder_sent`.
  - The last reminder uses the final wording.
  - Reminder messages do not restart the silence clock.
- **Auto-close.** At `closeAfterFinalMin` after the final reminder (or at the first-reminder time when `reminderCount` is 0), the chat closes with reason `no_response`.
  - It sends the closing message, then follows the normal close path: the slot is freed and the next chat is assigned.
  - Actor `airis`. Audit `chat.closed_no_response`. Event `chat.closed`.
  - The case: an opened case stays open, and no new ticket is created when none was opened.
  - The survey: with an opened case it is held on that ticket with the reason `No response from the customer`. With no case, no survey is written; the close returns ticket null and survey `not_sent`.
  - Close label: `Chat Closed · No Response`.
- **A customer reply** resets the cycle: the reminder count goes back to 0.
- **Agents** may also choose **No Response** as a close reason themselves.
- **Wording** lives in `packages/scenarios/data/reminders.yaml` (loaded and validated by `packages/scenarios`). It never names the customer:
  - `regular` (one line per reminder before the final one; two lines cover a count of 3)
  - `final` (uses `{closeIn}`, for example "2 minutes" or "30 seconds" under demo speed)
  - `closed`, `closeLabel`, `surveyHeldReason`
  - `tag` (uses `{number}`, `{of}` and `{agent}`, the agent's first name)

## 4. Demo control: Customer Goes Quiet

- `POST /v1/simulator/chats/{id}/quiet { quiet }` returns `{ chatId, quiet }`. Audit `simulator.customer_quiet`. It is available in Simulator mode only; Live Production returns 403.
- While a chat is quiet, the simulator sends no scripted or free-text customer replies for it. `ChatDetail.customerQuiet` shows the state.
- The Workbench chat header's more menu (⋮) offers **Customer Goes Quiet (Demo)** and **Customer Replies Again (Demo)**.
- **Demo walk:**
  1. Open Priya and press Customer Goes Quiet (before replying, so her scripted answer is held).
  2. Send the suggested reply.
  3. The inbox shows Waiting on Customer, then `Reminder 1 of 2`, then `Reminder 2 of 2 · Closes in 0:20`.
  4. The chat moves to Ended Chats as `No Response`, and the next waiting chat takes the slot.

## 5. Tests

- **API**
  - waitingOn, waitLevel and order for a mixed inbox
  - each reminder's time and tag, the final wording, and reset on reply
  - auto-close effects: case unchanged, survey held, slot reassigned, audit
  - settings validation and audit
  - CHAT_REMINDERS=off
  - the quiet flag stops simulator replies
  - mood values through the scenarios and the emotion task
- **Web unit:** the MoodAvatar state machine (loop, transition and back to loop, reduced motion, chat switch) using the manifest durations.
- **e2e** (`tests/e2e/08-inbox-moods.spec.ts`): the mood transition on Nadia's price question, no filter buttons, overdue-first then fastest-replier order, the row layout (arrow, name, reply time, clock time), the overdue pill, and Priya's quiet demo with fast settings through to auto-close. Screenshots at 1366×768 go to `<E2E_OUT_DIR>/moods/`.

## Kept Warm (Waiting for a Free Slot)

When every slot is busy, a new chat waits in **Kept Warm by AI**. Airis now tells that customer so, in both Simulator and Live:
- **On arrival:** `keepWarm.first` from `reminders.yaml`, tagged `Airis to Customer · Kept Warm, Waiting for a Free Slot`.
- **Still waiting `followUpAfterSeconds` later (120):** `keepWarm.followUp`, once. Nothing more, and nothing once an agent has the chat.
- Each message is audited as `airis.kept_warm` (`first` or `follow_up`). The waiting rules ignore Kept Warm messages, so on assignment the agent still owes the reply and no reminder starts.
- The simulated customer does not answer them: a scripted customer has nothing left to send at that step, and a Live customer's turn is refused (409) until an agent has the chat.
- `KEEP_WARM=off` turns it off; the unit tests and the older test stacks set it. Code: `apps/api/src/chats/keepWarm.ts`. Tests: `apps/api/src/keep-warm.test.ts`, `apps/api/src/live.test.ts`.
