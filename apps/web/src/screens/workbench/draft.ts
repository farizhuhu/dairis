/**
 * The composer draft and the Airis check of a rewrite, as a pure state machine. No React, no network.
 * Every check is keyed by chat id, the draft text it ran on and a request sequence number.
 * A result is dropped when the chat changed, the text changed or a newer request started.
 */
export type Block = { original: string; reason: string; rewrite: string };
export type CheckStatus = "idle" | "pending" | "passed" | "blocked" | "error";

export interface DraftState {
  chatId: string | null;
  text: string;
  /** Sequence number of the latest check request. Bumped by every request and every edit that cancels one. */
  seq: number;
  status: CheckStatus;
  /** The text the last settled check ran on. */
  checkedText: string | null;
  /** Reason and rewrite from a check that blocked. */
  blocked: { reason: string; rewrite: string | null } | null;
}

export interface CheckRequest { chatId: string; text: string; seq: number }
export interface CheckOutcome { result: "passed" | "blocked" | "error"; reason?: string; rewrite?: string }

export const initialDraft = (chatId: string | null = null, text = ""): DraftState => ({ chatId, text, seq: 0, status: "idle", checkedText: null, blocked: null });

/** The agent typed or cleared text. A check still running no longer applies to this text, so it is cancelled. */
export function edit(s: DraftState, text: string): DraftState {
  if (text === s.text) return s;
  return s.status === "pending" ? { ...s, text, seq: s.seq + 1, status: "idle" } : { ...s, text };
}

/** Use Rewrite: the rewrite goes into the composer and a check starts on exactly that text. */
export function startRewriteCheck(s: DraftState, rewrite: string): { state: DraftState; request: CheckRequest | null } {
  if (!s.chatId || !rewrite.trim()) return { state: s, request: null };
  const seq = s.seq + 1;
  return { state: { ...s, text: rewrite, seq, status: "pending", checkedText: null, blocked: null }, request: { chatId: s.chatId, text: rewrite, seq } };
}

/** Applies a finished check. Stale results (other chat, older text, older request) change nothing. */
export function receive(s: DraftState, req: CheckRequest, out: CheckOutcome): DraftState {
  if (s.chatId !== req.chatId || s.seq !== req.seq || s.text !== req.text || s.status !== "pending") return s;
  if (out.result === "passed") return { ...s, status: "passed", checkedText: req.text, blocked: null };
  if (out.result === "blocked") return { ...s, status: "blocked", checkedText: req.text, blocked: { reason: out.reason ?? "unconfirmed_promise", rewrite: out.rewrite ?? null } };
  return { ...s, status: "error", checkedText: req.text, blocked: null };
}

/** Why Send is off, or null when it is on. Sending always needs its own click; the server re-checks. */
export function sendBlockedBy(s: DraftState, ctx: { block: Block | null; busy: boolean }): "empty" | "busy" | "checking" | "original" | "blocked" | null {
  if (!s.text.trim()) return "empty";
  if (ctx.busy) return "busy";
  if (s.status === "pending") return "checking";
  if (ctx.block && s.text === ctx.block.original) return "original";
  if (s.status === "blocked" && s.checkedText === s.text) return "blocked";
  return null;
}
export const canSend = (s: DraftState, ctx: { block: Block | null; busy: boolean }) => sendBlockedBy(s, ctx) === null;

/** useRewrite goes to the server only while the composer holds the rewrite word for word. */
export const useRewriteFlag = (s: DraftState, block: Block | null): boolean => !!block && s.text === block.rewrite;

/** What the block area shows: the full alert, nothing, or the pastel note after a passed rewrite. */
export function blockView(s: DraftState, block: Block | null): "alert" | "applied" | "none" {
  if (s.status === "blocked" && s.checkedText === s.text) return "alert";
  if (!block) return "none";
  if (s.status === "passed" && s.checkedText === s.text && s.text === block.rewrite) return "applied";
  if (s.status === "pending") return "none";
  // The alert belongs to the blocked text. Once the box holds anything else it goes away; only a failed check of the rewrite keeps it, so Use Rewrite can be tried again.
  return s.text === block.original || (s.status === "error" && s.text === block.rewrite) ? "alert" : "none";
}

/** The Articulator AI strip never gives an "Easy for ..." verdict while the Message Blocked panel is showing. */
export const articulatorStripAllowed = (view: ReturnType<typeof blockView>): boolean => view !== "alert";

export type DraftAction =
  | { type: "reset"; chatId: string | null; text: string }
  | { type: "edit"; text: string }
  | { type: "rewrite"; rewrite: string }
  | { type: "result"; request: CheckRequest; outcome: CheckOutcome };

export function draftReducer(s: DraftState, a: DraftAction): DraftState {
  switch (a.type) {
    case "reset": return { ...initialDraft(a.chatId, a.text), seq: s.seq + 1 };
    case "edit": return edit(s, a.text);
    case "rewrite": return startRewriteCheck(s, a.rewrite).state;
    case "result": return receive(s, a.request, a.outcome);
  }
}
