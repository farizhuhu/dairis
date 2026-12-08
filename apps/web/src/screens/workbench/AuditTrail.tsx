import { useEffect, useState } from "react";
import { getChatAudit } from "../../api/client";
import type { AuditTrailRowT } from "../../api/types";
import { Button, StatusPill, type Tone } from "../../ui";
import { timeLabelSeconds } from "../shared/load";

/** The API's tone for a row to a pastel pill. stop is the pastel problem tone, never brand red. */
const TONES: Record<AuditTrailRowT["tone"], Tone> = { ok: "ok", warn: "watch", stop: "alert", info: "info" };

const th = { textAlign: "left", fontSize: 12.5, fontWeight: 700, color: "var(--muted-on-lavender)", padding: "8px 12px", borderBottom: "1.5px solid var(--line)", whiteSpace: "nowrap", position: "sticky", top: 0, background: "#fff" } as const;
const td = { padding: "9px 12px", borderBottom: "1px solid var(--line)", fontSize: 14, verticalAlign: "top" } as const;

/**
 * The chat Audit Trail: every Airis decision on this chat, newest first, as the API read them from audit_events.
 * It shows what the API returns and decides nothing. `refreshKey` changes when the chat changes (an event arrived), so an open dialog refetches.
 */
export function AuditTrail({ chatId, refreshKey, onClose }: { chatId: string; refreshKey: unknown; onClose: () => void }) {
  const [rows, setRows] = useState<AuditTrailRowT[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void getChatAudit(chatId).then((r) => {
      if (!live) return;
      if (r.ok) { setRows(r.data.rows); setError(null); } else setError(r.unavailable ? "Not available yet" : r.error);
    });
    return () => { live = false; };
  }, [chatId, refreshKey]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(32,20,90,0.35)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label="Audit Trail" style={{ width: 880, maxWidth: "100%", maxHeight: "86vh", background: "#fff", borderRadius: 16, boxShadow: "0 24px 64px rgba(32,20,90,0.28)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "16px 20px 10px" }}>
          <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
            <h2 style={{ margin: 0, fontSize: 22, lineHeight: "28px", color: "var(--purple)" }}>Audit Trail</h2>
            <span style={{ fontSize: 14, color: "var(--ink-muted)" }}>Every Airis decision on this chat, newest first.</span>
          </span>
          <Button variant="secondary" autoFocus onClick={onClose} aria-label="Close" style={{ borderRadius: 999, padding: "0 20px" }}>Close</Button>
        </div>
        <div style={{ overflow: "auto", padding: "0 8px 16px" }}>
          {error && <p role="alert" style={{ margin: "8px 12px", fontSize: 14, color: "var(--status-watch-ink)", fontWeight: 600 }}>{error}</p>}
          {rows && rows.length === 0 && <p style={{ margin: "12px", fontSize: 14.5, color: "var(--ink-muted)" }}>No Airis decisions on this chat yet.</p>}
          {rows && rows.length > 0 && (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr><th style={th}>Time</th><th style={th}>Decision</th><th style={th}>Checked By</th><th style={th}>Actor</th><th style={th}>Outcome</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-tone={r.tone}>
                    <td style={{ ...td, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{timeLabelSeconds(r.at)}</td>
                    <td style={td}><StatusPill tone={TONES[r.tone]}>{r.decision}</StatusPill></td>
                    <td style={td}>{r.checkedBy ?? <span aria-label="Not recorded" style={{ color: "var(--ink-muted)" }}>—</span>}</td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{r.actor}</td>
                    <td style={td}>{r.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
