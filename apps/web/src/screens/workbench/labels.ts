import type { CloseReason } from "../../api/types";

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
};

/** Falls back to the code with underscores as spaces, so a new code never shows raw. */
const plain = (code: string) => code.replace(/_/g, " ");
export const caseActionLabel = (a: string): string => (CASE_ACTION_LABEL as Record<string, string>)[a] ?? plain(a);
export const closeReasonLabel = (r: string): string => (CLOSE_REASON_LABEL as Record<string, string>)[r] ?? plain(r);
