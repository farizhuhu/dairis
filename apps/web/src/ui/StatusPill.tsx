import type { ReactNode } from "react";

export type Tone = "ok" | "watch" | "alert" | "critical" | "info" | "neutral";

const colours: Record<Tone, { bg: string; ink: string }> = {
  ok: { bg: "var(--status-ok-bg)", ink: "var(--status-ok-ink)" },
  watch: { bg: "var(--status-watch-bg)", ink: "var(--status-watch-ink)" },
  alert: { bg: "var(--status-alert-bg)", ink: "var(--status-alert-ink)" },
  critical: { bg: "var(--status-critical-bg)", ink: "var(--status-critical-ink)" },
  info: { bg: "var(--status-info-bg)", ink: "var(--status-info-ink)" },
  neutral: { bg: "var(--status-neutral-bg)", ink: "var(--status-neutral-ink)" },
};

type Props = { tone?: Tone; blink?: boolean; children: ReactNode };

/** `blink` applies only to the critical tone, and only when the administrator has blinking on. */
export function StatusPill({ tone = "neutral", blink = false, children }: Props) {
  const c = colours[tone];
  const cls = blink && tone === "critical" ? "blink" : undefined;
  return (
    <span className={cls} style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", background: c.bg, color: c.ink, borderRadius: 999, padding: "2px 12px", fontSize: 13, lineHeight: "20px", fontWeight: tone === "critical" ? 700 : 600 }}>
      {children}
    </span>
  );
}
export { StatusPill as Badge };
