import { Button } from "../../ui";

/** Loading, empty and error states for the inbox, the conversation and the Airis column. An error always offers Retry. */
export function StateMessage({ kind, title, text, onRetry, dark = false }: { kind: "loading" | "empty" | "error"; title: string; text?: string; onRetry?: () => void; dark?: boolean }) {
  const muted = dark ? "var(--on-chrome-3)" : "var(--ink-muted)";
  return (
    <div role={kind === "error" ? "alert" : "status"} aria-busy={kind === "loading" || undefined} style={{ margin: "auto", padding: "24px 18px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, maxWidth: 380, color: muted }}>
      {kind === "loading" && <span aria-hidden="true" className="wb-spin" />}
      <strong style={{ fontSize: 17, color: dark ? "var(--on-chrome)" : "var(--ink)" }}>{title}</strong>
      {text && <span style={{ fontSize: 14 }}>{text}</span>}
      {kind === "error" && onRetry && <Button variant={dark ? "secondary" : "primary"} onClick={onRetry} style={{ minHeight: 40 }}>Retry</Button>}
    </div>
  );
}
