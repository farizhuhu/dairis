import type { CloseReason } from "../../api/types";
import { sentenceCase } from "../../ui/copy";

/** Readable copy for API enum codes. The case labels match the Case Check verdicts. */
export const CASE_ACTION_LABEL: Record<"new" | "reopen" | "follow_up", string> = {
  new: "New Case",
  reopen: "Reopened Case",
  follow_up: "Follow-Up on Open Case",
};

export const CLOSE_REASON_LABEL: Record<CloseReason, string> = {
  resolved: "Resolved",
  pending_technician: "Pending Technician",
  pending_delivery: "Pending Delivery",
  abuse_policy: "Abuse Policy",
  no_response: "No Response",
};

/** Falls back to the code with underscores as spaces, so a new code never shows raw. */
const plain = (code: string) => code.replace(/_/g, " ");
export const caseActionLabel = (a: string): string => (CASE_ACTION_LABEL as Record<string, string>)[a] ?? plain(a);
export const closeReasonLabel = (r: string): string => (CLOSE_REASON_LABEL as Record<string, string>)[r] ?? plain(r);

export const BLOCK_REASON_LABEL: Record<string, string> = {
  unconfirmed_promise: "This makes a promise we cannot confirm.",
  unprofessional_language: "This reply is not professional.",
  check_unavailable: "The message check is unavailable.",
};
/** Underscores to spaces, capital first letter, acronyms such as SIM and NRIC kept upper-case. */
const sentence = (code: string) => sentenceCase(plain(code).trim());
export const blockReasonLabel = (r: string): string => BLOCK_REASON_LABEL[r] ?? `${sentence(r)}.`;
/** Intents read as sentence case without underscores, e.g. "Roaming activation", "SIM delivery status". */
export const intentLabel = (i: string): string => sentence(i);
