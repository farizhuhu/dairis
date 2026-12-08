import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import type { HeldReply, MessageCheck } from "@dairis/contracts";
import type { z } from "zod";
import type { CaseCheckOut, HandoverOut } from "../ai/types.js";
import type { Db } from "../context.js";

/** Step-engine bookkeeping for one chat, stored as JSON in chats.state. Only the engine writes it. Tokens, never real answers. */
export interface ChatState {
  /** Customer replies received for the current step. */
  replies: number;
  verifyRequested: boolean;
  verifyPassed: number;
  /** Abuse warnings sent so far (0, 1 or 2). */
  warnings: number;
  /** An abuse-policy action is scheduled and has not run yet. */
  policyPending: boolean;
  supervisorAlerted: boolean;
  suggestion: string | null;
  handover: HandoverOut | null;
  caseCheck: CaseCheckOut | null;
  lastBlock: { original: string; reason: string; rewrite: string } | null;
  /** Workbench Option 1: the case opened through POST /v1/chats/{id}/case. Closing reuses it. */
  openedCase: { ticketId: string; action: "new" | "reopen" | "follow_up"; linkedTicket: string | null } | null;
  /** Gold Cases: playbook items the agent confirmed, by "PB-022:v1" then item id. Never customer text. */
  playbook: Record<string, Record<string, { branch: number | null; at: string }>>;
  /**
   * Chat reminders (docs/inbox-reminders-moods.md section 3). `since` is the silence start the count belongs to: when the customer
   * or the agent writes, the silence start moves and the count reads as 0. closesAt is set once the final reminder is sent.
   */
  reminders: { since: string; sent: number; closesAt: string | null } | null;
  /** Demo control (Simulator mode): the simulator sends no customer replies while this is true. */
  quiet: boolean;
  /** Reply consolidation (docs/reply-consolidation.md): the agent's held reply, its bookkeeping, the rolling analysis and the caches. */
  hold: HeldReply | null;
  /** Per held part, the classification when it was added (for the topic-change exception), and greetings folded into the held answer. */
  holdMeta: { topics: Array<string | null>; greetings: string[] } | null;
  /** A greeting-only reply that was warned or blocked and is not yet sent; the answer that follows folds it (messages avoided). */
  pendingGreeting: string | null;
  /** LM1/LM2: version is the number of customer messages the summary covers. */
  analysis: { version: number; summary: string; intent: string; language: string } | null;
  /** LM4: message_check results by "version:hash". */
  checkCache: Record<string, z.infer<typeof MessageCheck>>;
  /** LM5: the last accepted send, for the debounce. */
  lastSend: { text: string; sendAnyway: boolean; at: string; check: z.infer<typeof MessageCheck> } | null;
  /** Multiple inquiries (docs/multi-inquiry.md): the selected inquiry (1 is the chat's own account), and the order identity checks were requested in. */
  activeInquiry: number;
  verifyOrder: number[];
  close: { ticketId: string | null; linkedTicket: string | null; incidentId: string | null; surveyStatus: "sent" | "held" | "not_sent"; surveyReason: string | null } | null;
}

export const emptyState = (): ChatState => ({ replies: 0, verifyRequested: false, verifyPassed: 0, warnings: 0, policyPending: false, supervisorAlerted: false, suggestion: null, handover: null, caseCheck: null, lastBlock: null, openedCase: null, playbook: {}, reminders: null, quiet: false, hold: null, holdMeta: null, pendingGreeting: null, analysis: null, checkCache: {}, lastSend: null, activeInquiry: 1, verifyOrder: [], close: null });

export function parseState(raw: string | null | undefined): ChatState {
  try {
    return { ...emptyState(), ...(JSON.parse(raw || "{}") as Partial<ChatState>) };
  } catch {
    return emptyState();
  }
}

export const stateOf = (chat: { state: string }) => parseState(chat.state);

/** Read-modify-write in one synchronous step (better-sqlite3 is synchronous, so no other write can interleave). */
export function patchState(db: Db, chatId: string, patch: Partial<ChatState>): ChatState {
  const row = db.select({ state: schema.chats.state }).from(schema.chats).where(eq(schema.chats.id, chatId)).get();
  const next = { ...parseState(row?.state), ...patch };
  db.update(schema.chats).set({ state: JSON.stringify(next) }).where(eq(schema.chats.id, chatId)).run();
  return next;
}
