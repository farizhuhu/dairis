import type { Tone } from "../../ui";

const MOOD_TONE: Record<string, Tone> = {
  Angry: "critical", Frustrated: "alert", Disappointed: "watch", Concerned: "watch", Neutral: "neutral",
  Reassured: "ok", Satisfied: "ok", Pleased: "ok", Happy: "ok",
};

/** Mood colours on the 9-mood scale (docs/inbox-reminders-moods.md section 1). Never brand red. Angry is the one bold tone. */
export const emotionTone = (emotion: string | null | undefined): Tone => MOOD_TONE[emotion ?? ""] ?? "neutral";

/** Maps a tone word from the API (for example "ok" or "amber") to a status tone. */
export function toneOf(word: string | null | undefined): Tone {
  switch ((word ?? "").toLowerCase()) {
    case "ok": case "green": case "good": case "success": return "ok";
    case "amber": case "watch": case "warn": case "warning": case "yellow": return "watch";
    case "alert": case "bad": case "red": return "alert";
    case "critical": return "critical";
    case "info": case "purple": return "info";
    default: return "neutral";
  }
}

export const TONE_STYLE: Record<Tone, { bg: string; ink: string; line: string }> = {
  ok: { bg: "#ECF8F1", ink: "var(--status-ok-ink)", line: "#9AD3B0" },
  watch: { bg: "#FFF8E6", ink: "var(--status-watch-ink)", line: "#E0A526" },
  alert: { bg: "#FEF1EF", ink: "var(--status-alert-ink)", line: "#F0A7A0" },
  critical: { bg: "#FDE4E1", ink: "var(--status-alert-ink)", line: "var(--status-critical-bg)" },
  info: { bg: "var(--purple-100)", ink: "var(--status-info-ink)", line: "var(--purple-200)" },
  neutral: { bg: "#fff", ink: "var(--ink)", line: "var(--line)" },
};

export type MoodIcon = "angry" | "concerned" | "neutral" | "smile";
const MOOD_ICON: Record<string, MoodIcon> = {
  Angry: "angry", Frustrated: "angry", Disappointed: "concerned", Concerned: "concerned", Neutral: "neutral",
  Reassured: "smile", Satisfied: "smile", Pleased: "smile", Happy: "smile",
};
/** Which small icon sits beside a mood pill. An unknown mood gets none. */
export const moodIcon = (emotion: string | null | undefined): MoodIcon | null => MOOD_ICON[emotion ?? ""] ?? null;
