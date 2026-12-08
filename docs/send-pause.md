# Message Sent and the Send Pause

Asked for by the demo owner on 8 Dec 2026: after a reply goes out, show that it was sent and switch Send off for 30 seconds, so the agent turns to their other chats instead of firing more messages into this one (each WhatsApp reply is charged). It builds on reply consolidation (`docs/reply-consolidation.md`) and the inbox waiting rules (`docs/inbox-reminders-moods.md`).

## 1. The rule (API)

- The pause starts when an **agent message is delivered** to the customer: a normal send, Use Suggested Reply, a held reply when it goes out (one merged message), Send Now, or a message sent separately (link, document, payment, legal, topic change).
- It does **not** start on a send that is only held, warned (greeting only), blocked or debounced. While a reply is held there is no pause, so the agent can keep adding to it, as reply consolidation needs.
- It **ends** at whichever comes first:
  - `sendPauseSec` seconds after that delivery;
  - the next customer message, because then it is the agent's turn and the customer must not wait.
- `ChatDetail.sendPausedUntil: string | null` (default null) is computed by the API from the messages: the last agent message's `sentAt` plus `sendPauseSec`, when no customer message came after it, the time has not passed, and `sendPauseSec` is above 0. Otherwise null. No state is stored.
- `POST /v1/chats/{id}/messages` during the pause returns **409** with `{ code: "send_paused", message, pausedUntil }`. The message reads: "Message sent. Send unlocks in 24 seconds, or as soon as the customer replies." Nothing is written and no model is called.
- Hold actions (Send Now, Edit), identity checks, inquiry actions, the Waiting for switch and the presenter demo controls are not sends and are never paused.

## 2. Setting

- `ChatTimingSettings` gains `sendPauseSec`: whole seconds, 0 to 120, default 30. 0 switches the pause off. It is part of `GET` and `PUT /v1/settings/chat-timing`; a change writes audit `settings.updated` like the other keys.
- The env `SEND_PAUSE=off` makes the default 0. The unit tests and every existing e2e stack use it, so their quick back-to-back sends are unchanged. The new spec turns it on through the settings route. `.env.example` documents it, and the live demo keeps the default 30.
- The Settings screen's chat timing card gets a field **Pause Send After a Reply (Sec)**, in seconds, with the caption "Send switches off for this long after a reply goes out, or until the customer replies. 0 turns it off."

## 3. Web

- While `sendPausedUntil` is in the future, a status line sits just above the reply box:
  - a pastel green pill **Message Sent** with a tick;
  - then, in sentence case: `Focus on your other chats. Send unlocks in 0:24, or as soon as the customer replies.` The countdown ticks from the API's timestamp with the shared `useNow` hook, as the inbox timers do.
- The Send button is disabled and reads **Send · 0:24**, with `aria-label` "Send, paused for 24 seconds". The reply box stays editable, so the agent can prepare the next message. Use Suggested Reply is disabled too, because it sends.
- When the countdown reaches 0, or the customer's reply arrives (the chat refetches on `message.received` as today), the line goes and Send is back. React never decides whether the pause applies. It shows the API's `sendPausedUntil`, and the API refuses a send it receives during the pause.
- A 409 `send_paused` (for example from a second tab) shows the API's message in the composer's usual note style, never brand red.
- Colours: the pill uses `--status-ok-bg` and `--status-ok-ink`. No red.

## 4. Tests

### Unit (`apps/api/src/send-pause.test.ts`, with `sendPauseSec` set to 30 in the test)
- After a delivered send, `sendPausedUntil` is the send time plus 30 s, and a second send gets 409 `send_paused` with no new message, no `ai_usage` row and no audit row.
- A customer message ends the pause at once: `sendPausedUntil` is null and the next send is accepted.
- The pause ends at 30 s (with a given time).
- A held send starts no pause. Adding to the hold is accepted. The pause starts when the hold is delivered, from the delivery time.
- A greeting-only warning, a blocked draft and a debounced repeat start no pause.
- `sendPauseSec: 0` means no pause. The setting validates 0 to 120, is audited, and `SEND_PAUSE=off` gives the default 0.
- Hold Send Now and Edit, `POST /v1/chats/{id}/waiting` and the identity actions are accepted during a pause.

### e2e (`tests/e2e/15-send-pause.spec.ts`, own stack `tests/e2e/pause-stack.ts` on ports api 4027, sim 4127, web 5190, copied from `articulator-stack.ts`, with `SEND_PAUSE=off`, `CHAT_REMINDERS=off`, `REPLY_CONSOLIDATION=off`)
- The spec sets `sendPauseSec` to 30 through the settings route.
- Open a chat and press **Customer Goes Quiet (Demo)**, so no customer reply ends the pause. Send a reply: the Message Sent pill and the line show, Send reads `Send · 0:2x` and is disabled, Use Suggested Reply is disabled, and the reply box still takes typing.
- Press **Customer Replies Again (Demo)** and send to another chat so a customer message arrives in the first chat (or use the simulator route the presenter control uses). The line goes and Send is enabled before 30 s.
- Set `sendPauseSec` to 3 and send: the line goes by itself after about 3 s.
- Nothing leaves this machine and the page throws no errors.
- Screenshots (1366 x 768, deviceScaleFactor 2) to `<E2E_OUT_DIR>/send-pause`: 01-message-sent, 02-unlocked-by-reply, 03-settings.

## 5. Done means
- `pnpm typecheck` shows 0 errors, `pnpm test` passes, spec 15 passes, and specs 06, 08, 09, 12, 13 and 14 still pass.
- `README.md` gets a short section, and `.env.example` gains `SEND_PAUSE`.
