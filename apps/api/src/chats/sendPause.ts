/** Message Sent and the Send Pause (docs/send-pause.md section 1). Computed from the messages; nothing is stored. */
export interface PauseMessage {
  sender: string;
  sentAt: string;
}

/**
 * Send is off until the last agent message's sentAt plus `sendPauseSec`, as long as no customer message came after it,
 * that time has not passed and the pause is above 0. Otherwise null. `messages` are in conversation order.
 */
export function sendPausedUntil(messages: PauseMessage[], sendPauseSec: number, now: Date): string | null {
  if (sendPauseSec <= 0) return null;
  let lastAgent = messages.length - 1;
  while (lastAgent >= 0 && messages[lastAgent].sender !== "agent") lastAgent--;
  if (lastAgent < 0) return null;
  if (messages.slice(lastAgent + 1).some((m) => m.sender === "customer")) return null;
  const until = Date.parse(messages[lastAgent].sentAt) + sendPauseSec * 1000;
  return until > now.getTime() ? new Date(until).toISOString() : null;
}

/** The API's 409 message, for example "Message sent. Send unlocks in 24 seconds, or as soon as the customer replies." */
export function sendPausedMessage(untilIso: string, now: Date): string {
  const sec = Math.max(1, Math.ceil((Date.parse(untilIso) - now.getTime()) / 1000));
  return `Message sent. Send unlocks in ${sec} ${sec === 1 ? "second" : "seconds"}, or as soon as the customer replies.`;
}
