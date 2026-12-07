import type { z } from "zod";
import type { Tone } from "@dairis/contracts";
type ApiTone = z.infer<typeof Tone>;
import type { Tone as PillTone } from "../../ui";

/**
 * Maps the contract `Tone` to a StatusPill tone. Normal states are pastel (ok, watch, alert, info, neutral).
 * `critical` lifts a negative tone to the bold vibrant tone: a negative score of 1, or a high-risk recommendation
 * blocked and awaiting approval. It changes nothing else. Never brand red.
 */
export function pillTone(tone: ApiTone, critical = false): PillTone {
  switch (tone) {
    case "positive": return "ok";
    case "mixed": return "watch";
    case "negative": return critical ? "critical" : "alert";
    case "info": return "info";
    default: return "neutral"; // "neutral" and "held"
  }
}

/** The lowest score, 1 of 5, is the one critical score. */
export const isCriticalScore = (score: number | null | undefined): boolean => score === 1;

/** Pastel card fills with a matching line; critical is a bold line on a pale fill. */
export const CARD_STYLE: Record<PillTone, { bg: string; line: string; width: number }> = {
  ok: { bg: "#ECF8F1", line: "#9AD3B0", width: 1.5 },
  watch: { bg: "#FFF8E6", line: "#E0A526", width: 1.5 },
  alert: { bg: "#FEF1EF", line: "#F0A7A0", width: 1.5 },
  critical: { bg: "#FEF1EF", line: "var(--status-critical-bg)", width: 2.5 },
  info: { bg: "var(--purple-100)", line: "var(--purple-200)", width: 1.5 },
  neutral: { bg: "#fff", line: "var(--line)", width: 1.5 },
};

/** Calibration change bars: purple, green or amber. */
export const BAR_COLOUR: Record<"purple" | "green" | "amber", string> = { purple: "var(--purple)", green: "var(--status-ok-strong)", amber: "#E0A526" };
