import type { ReactNode } from "react";

/** A summary tile: label, value, note. `accent` is the one Daythree red value on a screen. */
export function Tile({ label, value, note, accent = false, valueSize = 20 }: { label: string; value: string; note: string; accent?: boolean; valueSize?: number }) {
  return (
    <div className="tile">
      <span className="tile-k">{label}</span>
      <strong style={{ fontSize: valueSize, lineHeight: 1.2, color: accent ? "var(--red)" : "var(--ink)" }}>{value}</strong>
      <span className="tile-note">{note}</span>
    </div>
  );
}

/** Text for a failed or missing route. 404, 501 and 503 read as not available yet. */
export function Unavailable({ what, unavailable, error }: { what: string; unavailable: boolean; error?: string }) {
  return (
    <div role="status" style={{ border: "1.5px dashed var(--line)", borderRadius: 12, padding: 14, color: "var(--ink-muted)", background: "#fff" }}>
      <strong style={{ color: "var(--ink)" }}>{unavailable ? "Not available yet" : "Could not load"}</strong>
      <div>{unavailable ? `${what} is not available from the API yet.` : (error ?? `${what} could not be loaded.`)}</div>
    </div>
  );
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="page-title">
      <h1>{title}</h1>
      {children}
    </div>
  );
}
