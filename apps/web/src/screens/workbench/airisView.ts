import type { Journey } from "@dairis/contracts";
import type { Tone } from "../../ui";

type CaseAction = "new" | "reopen" | "follow_up";
type TicketStatus = "open" | "resolved" | "disputed";

/** Queue name shown as a header chip. The Workbench has one queue today. */
export const QUEUE_NAME = "General";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "2 contacts · 2 channels · 8 days", singular and plural right; "Today" instead of "0 days". Null when the API sent no summary. */
export const journeySummaryText = (s: Journey["summary"] | undefined): string | null =>
  s ? `${plural(s.contacts, "contact")} · ${plural(s.channels, "channel")} · ${s.days === 0 ? "Today" : plural(s.days, "day")}` : null;

/** The primary action of the Case Check card, from the case action. */
export function caseButtonLabel(action: CaseAction, linkedTicket?: string | null): string {
  if (action === "new") return "Open a New Case";
  if (action === "reopen") return linkedTicket ? `Reopen ${linkedTicket}` : "Reopen Case";
  return linkedTicket ? `Attach to ${linkedTicket}` : "Attach to Open Case";
}

/** The confirmation after the case route succeeded, from panel.openedCase. */
export function openedCaseText(c: { ticketId: string; action: CaseAction }): string {
  if (c.action === "reopen") return `Case ${c.ticketId} Reopened`;
  if (c.action === "follow_up") return `Attached to Case ${c.ticketId}`;
  return `Case ${c.ticketId} Opened`;
}

export const ticketStatusLabel = (s: TicketStatus): string => (s === "resolved" ? "Resolved" : s === "disputed" ? "Disputed" : "Open");
export const ticketStatusTone = (s: TicketStatus): Tone => (s === "resolved" ? "ok" : s === "disputed" ? "alert" : "watch");
