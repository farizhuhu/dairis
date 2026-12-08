import type { InquiryT, SearchTypeT, AccountMatchT } from "../../api/types";
import type { Tone } from "../../ui";

/** The type chips of Find an Account, in order. The API's SearchType values; labels are Title Case. */
export const SEARCH_TYPES: { id: SearchTypeT; label: string }[] = [
  { id: "any", label: "Any" },
  { id: "phone", label: "Phone" },
  { id: "account_no", label: "Account No." },
  { id: "nric", label: "NRIC" },
  { id: "passport", label: "Passport" },
  { id: "email", label: "Email" },
  { id: "ticket", label: "Ticket No." },
];

/** The topic names the API accepts for an added inquiry (accounts.yaml). The API checks the choice. */

const NOUN: Record<string, string> = { phone: "a phone number", account_no: "an account number", nric: "an NRIC", passport: "a passport number", email: "an email address", ticket: "a ticket number" };
const NAME: Record<string, string> = Object.fromEntries(SEARCH_TYPES.map((t) => [t.id, t.label]));

/** The chip to highlight after a search. When the agent chose Any, it follows what the API detected. */
export function highlightedType(searched: SearchTypeT, detected: string): SearchTypeT {
  if (searched !== "any") return searched;
  return detected === "unknown" ? "any" : (detected as SearchTypeT);
}

/** The caption under the type chips after a search made with Any. Null when the agent picked the type. */
export function detectedCaption(searched: SearchTypeT, detected: string): string | null {
  if (searched !== "any") return null;
  if (detected === "unknown") return "Airis could not tell what this is. Pick a type and search again.";
  return `Looks like ${NOUN[detected] ?? "that type"}, so Airis picked ${NAME[detected] ?? detected}. Tap another type to change it.`;
}

export const matchHeading = (n: number): string => (n === 0 ? "No Match" : n === 1 ? "1 Match" : `${n} Matches`);

export const noMatchText = (detected: string): string =>
  detected === "unknown" ? "Nothing to look up yet. Pick a type and try again." : "No account on file matches that exactly. Check it, or tap another type.";

export const RELATION_PILL: Record<AccountMatchT["relation"], { label: string; tone: Tone }> = {
  same_owner: { label: "Same Owner", tone: "info" },
  third_party: { label: "Different Owner", tone: "watch" },
  in_this_chat: { label: "Already in This Chat", tone: "neutral" },
};

/** "Kirana Postpaid 98" reads "Postpaid 98" in a chip, where the brand is understood. */
export const shortAccount = (name: string): string => name.replace(/^Kirana\s+/, "");

export type ChipStatus = { kind: "verified" } | { kind: "pill"; label: "Verify" | "Authorise"; tone: "watch" };

/** What an inquiry chip shows after the topic: a tick when verified, otherwise the next thing the API says is missing. */
export function chipStatus(i: InquiryT): ChipStatus {
  if (i.verified) return { kind: "verified" };
  if (i.relation === "third_party" && i.authorisation !== "granted") return { kind: "pill", label: "Authorise", tone: "watch" };
  return { kind: "pill", label: "Verify", tone: "watch" };
}

/** The pill on the closed Customer Details line. */
export function detailsStatus(i: InquiryT | undefined, fallbackVerified: boolean): { label: string; tone: "ok" | "watch" } {
  if (!i) return fallbackVerified ? { label: "Verified", tone: "ok" } : { label: "Not Verified", tone: "watch" };
  if (i.verified) return { label: "Verified", tone: "ok" };
  return { label: `Not Verified · ${i.verifyPassed} of ${i.of} Checks`, tone: "watch" };
}

/** The pill on an inquiry's Identity Verification card in the thread. */
export const inquiryCardChip = (i: InquiryT | undefined, received: number): string =>
  i?.verified ? `Verified (${i.verifyPassed}/${i.of})` : `In Progress (${i ? i.verifyPassed : received}/${i?.of ?? 3})`;
