# Waiting for Agent / Waiting for Customer Switch

Asked for by the demo owner on 8 Dec 2026. It builds on the inbox waiting rules in `docs/inbox-reminders-moods.md` sections 2 and 3.

## 1. Why the switch exists

Airis decides whose turn it is from the last message. The customer wrote last, so the chat is Waiting on Agent. The agent or Airis wrote last, so it is Waiting on Customer. Two everyday cases get this wrong:

- **The customer will come back.** For example, "Let me find my bill and get back to you." The customer wrote last, so the agent's wait timer runs, turns amber, then blinks, and the chat stays at the top of the inbox. That is a false alarm, and it counts against the agent's response time. The agent presses **Waiting for Customer**. The timer stops, the turn arrow points up, the chat moves down to the Waiting on Customer part of the inbox, and the normal reminder cycle starts from that moment.
- **The agent owes a reply.** For example, "Let me check with the billing team and come back to you in 10 minutes." The agent wrote last, so Airis would send "Are you still there?" reminders and could close the chat as No Response, even though the customer is the one waiting. That is embarrassing, and each reminder is a paid WhatsApp message. The agent presses **Waiting for Agent**. No reminders go out, the turn arrow points down, the wait timer starts from 0:00, and the chat goes up to the Waiting on Agent part, so it is not forgotten.

The switch lasts until the next message from the customer or the agent. After that, the last-message rule takes over again. Airis messages (greeting, reminders) do not end it.

## 2. API

### State
- Add to `ChatState` in `apps/api/src/airis/state.ts` (JSON in `chats.state`, so no schema change): `waitSet: { on: "agent" | "customer"; at: string; by: string } | null`, default null. Old rows read null.

### The rule (`apps/api/src/chats/waiting.ts`)
- `computeWait(chat, messages, reminderTag, waitSet?)` takes the stored switch.
- The switch **applies** when all of these hold:
  - the chat is assigned and not ended;
  - there is at least one customer-facing message;
  - no customer or agent message has `sentAt` later than `waitSet.at`. Airis messages to the customer (greeting, reminders, closing) do not count.
- When it applies: `waitingOn = waitSet.on` and `waitingSince = waitSet.at`. `lastCustomerAt` is unchanged.
- When it does not apply, the last-message rule is used exactly as today.
- `Wait` gains `setAt: string | null`: `waitSet.at` when the switch applies, else null.
- Effects that follow with no further code:
  - `waitLevel` for a switched Waiting on Agent counts from `waitSet.at`.
  - the inbox order uses the new `waitingOn` and `waitingSince`.
  - the reminder plan counts silence from `waitSet.at` for a switched Waiting on Customer.
  - a switched Waiting on Agent has no reminders and is never auto-closed.
- Pass `stateOf(chat).waitSet` everywhere `computeWait` is called: views, the scheduler and reminders (`situationOf`).

### Route: `POST /v1/chats/{id}/waiting`
- Body `SetWaiting { waitingOn: "agent" | "customer" }`. Response `SetWaitingResponse { chatId, waitingOn, waitingSince, setAt }` (setAt null when the request matched the last-message rule and cleared the switch).
- Contracts first, in `packages/contracts` (zod).
- 409 when the chat has ended ("This chat has ended"), is not assigned ("This chat is still waiting for an agent"), or has no customer-facing message yet ("Nothing has been said in this chat yet"). 404 for an unknown chat. 400 for a bad body.
- If the requested side equals what the last-message rule gives, the stored switch is cleared (back to automatic). Otherwise it is stored with `at` = now and `by` = the chat's agent id.
- Runs under the chat lock in the engine (`engine.setWaiting(chatId, on, actor)`).
- Writes audit `chat.waiting_set { waitingOn, automatic, cleared }`, where `automatic` is the last-message rule's side.
- Publishes `chat.waiting_changed { chatId, waitingOn, waitLevel }` at once, so open inboxes refetch without waiting for the scheduler tick. If the scheduler publishes the same change again on its next tick, that is harmless.
- Works in Simulator and Live Production alike: it is an agent action, not a demo control.

### Views
- `ChatSummary` (and so `ChatDetail`) gains `waitingSetAt: string | null` (default null): `setAt` from `computeWait`.

## 3. Web

### Composer button row
- One toggle button in the composer's button row, immediately to the left of **Send** (after Use Suggested Reply, Verify Identity or any other next-action button). It is not in the chat header. It is a real `<button>` (`WaitingToggle` in `WaitingSwitch.tsx`), 44 px high like Send, and shows the inbox turn arrow (`TurnArrow`, 18 px) and the current state in Title Case: **Waiting for Agent** or **Waiting for Customer**.
- The state shown is the API's `waitingOn`. With `waitingOn` null (ended or unassigned) the button is hidden.
- Accessible name: the current state (`aria-label` "Waiting for Agent"). `title`: what a click does ("Switch to Waiting for Customer").
- One click calls `POST /v1/chats/{id}/waiting` with the other side and then refetches the chat and the inbox. While the call runs, the button is disabled (`aria-disabled`, faded). A 409 shows the API's message in the usual note style (never brand red).
- Caption and note (`WaitingCaption`): in the left cell of the same row, beside the buttons, so the layout does not move. While `waitingSetAt` is set, a caption in sentence case: `Set by you at 9:32 am · Until the next message`, using the shared `timeLabel` helper. The API's note uses `role="alert"`.
- Colours: Agent state is filled brand purple with white text; Customer state is a pale grey fill with ink text, matching the turn arrow colours. No red.
- Keyboard: Enter or Space presses it, as for any button.
- Nothing may overlap at 1366 x 768 and 1536 x 768; the row wraps if the buttons do not fit.

### Inbox row
- No new element. The turn arrow already follows `waitingOn`. When `waitingSetAt` is set, the arrow's `title` and `aria-label` add ` · Set by agent` (for example "Waiting on customer · Set by agent").

### No business logic in React
- The web shows what the API returns. It never works out whose turn it is.

## 4. Tests

### Unit (`apps/api/src/waiting-switch.test.ts`)
- `computeWait` with a switch: applies; ignored after a later customer message; ignored after a later agent message; still applies after a later Airis reminder; ignored on an ended or unassigned chat.
- The route:
  - customer wrote last, set customer: `waitingOn` customer, `waitingSince` = the switch time, `waitLevel` null, the summary shows `waitingSetAt`, audit `chat.waiting_set` with `automatic: "agent", cleared: false`, and one `chat.waiting_changed` event.
  - then set agent: the switch is cleared, `cleared: true`, `waitingSetAt` null.
  - agent wrote last, set agent: `waitLevel` counts from the switch (ok, then overdue at `agentWaitAlertMin`, by the scheduler tick with a given time).
  - Reminders: with reminders on, a switched Waiting on Agent gets no reminder and no auto-close even long past the times. A switched Waiting on Customer gets reminder 1 at `firstReminderAfterMin` after the switch, not after the customer's last message.
  - The next customer or agent message ends the switch.
  - 409 for ended, unassigned and empty chats; 404 for unknown; 400 for a bad body.
  - Old chat state with no `waitSet` reads as null.

### e2e (`tests/e2e/14-waiting-switch.spec.ts`, its own stack like `articulator-stack.ts`, with `CHAT_REMINDERS=off` and `REPLY_CONSOLIDATION=off`)
- Open a chat that is waiting on the agent: the toggle reads Waiting for Agent, sits left of Send in the same row, and the row has the down arrow and the timer under the face.
- Click the toggle: it reads Waiting for Customer, the caption reads "Set by you at … · Until the next message", the row's arrow points up, the timer under the face is gone, and the row moves below every chat still waiting on the agent.
- Click it again: back to Waiting for Agent (automatic), no caption.
- Send a reply: Waiting on Customer by the normal rule, no caption. Click the toggle: Waiting for Agent, the caption shows, the row's arrow points down and the timer starts from 0:0x.
- Nothing leaves this machine and the page throws no errors.
- Screenshots (1366 × 768, deviceScaleFactor 2) to `<E2E_OUT_DIR>/waiting-switch`: 01-agent-auto, 02-set-customer, 03-inbox-moved, 04-set-agent-after-reply.

## 5. Done means
- `pnpm typecheck` shows 0 errors, `pnpm test` passes, the new e2e spec passes, and specs 06, 07, 09, 12 and 13 still pass.
- `README.md` gets a short section.
