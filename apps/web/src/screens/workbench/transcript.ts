import type { AirisPanel } from "@dairis/contracts";
import type { ChatMessageT } from "../../api/types";

export type TranscriptEntry =
  | { kind: "customer"; message: ChatMessageT; showName: boolean }
  | { kind: "agent"; message: ChatMessageT }
  | { kind: "airis"; message: ChatMessageT }
  | { kind: "verification"; id: string; sentAt: string; checks: string[] };

/**
 * Turns the API's messages into what the transcript draws. Consecutive customer answers to identity checks
 * (verificationCheck set) become one verification entry; their placeholder text is dropped here and never shown.
 * The first customer message of a run carries the name label.
 */
export function buildTranscript(messages: ChatMessageT[]): TranscriptEntry[] {
  const out: TranscriptEntry[] = [];
  let previous: "customer" | "other" = "other";
  for (const m of messages) {
    if (m.sender === "customer" && m.verificationCheck) {
      const last = out[out.length - 1];
      if (last && last.kind === "verification") last.checks.push(m.verificationCheck);
      else out.push({ kind: "verification", id: m.id, sentAt: m.sentAt, checks: [m.verificationCheck] });
      previous = "other";
      continue;
    }
    if (m.sender === "customer") { out.push({ kind: "customer", message: m, showName: previous !== "customer" }); previous = "customer"; continue; }
    out.push({ kind: m.sender, message: m });
    previous = "other";
  }
  return out;
}

type Verification = AirisPanel["verification"];

/** "Verified (3/3)" or "In Progress (1/3)", for the Identity Verification card in the transcript. */
export const verificationCardChip = (v: Verification | null | undefined, received: number): string =>
  v?.verified ? `Verified (${v.passed}/${v.of})` : `In Progress (${v ? v.passed : received}/${v?.of ?? 3})`;

/** The header chip: "Verified 3/3", "Verifying 1/3" or "Not Verified". */
export function verificationHeaderChip(v: Verification | null | undefined): { label: string; tone: "ok" | "watch" | "neutral" } {
  if (!v) return { label: "Not Verified", tone: "neutral" };
  if (v.verified) return { label: `Verified ${v.passed}/${v.of}`, tone: "ok" };
  if (v.passed > 0) return { label: `Verifying ${v.passed}/${v.of}`, tone: "watch" };
  return { label: "Not Verified", tone: "neutral" };
}
