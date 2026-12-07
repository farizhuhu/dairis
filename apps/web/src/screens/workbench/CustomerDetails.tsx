import { useEffect, useState } from "react";
import type { AirisPanel } from "@dairis/contracts";
import type { ChatDetailT, FieldName } from "../../api/types";
import { StatusPill } from "../../ui";
import { Chevron, Lock } from "./icons";
import { RevealButton } from "./RevealButton";
import type { Revealed } from "./useWorkbench";

/** Seconds left on the live reveal, ticking while one is showing. */
function useCountdown(revealed: Revealed | null): number {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!revealed) return;
    const t = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(t);
  }, [revealed]);
  return revealed ? Math.max(0, Math.ceil((revealed.until - Date.now()) / 1000)) : 0;
}

export function CustomerDetails({ detail, panel, revealed, note, onReveal }: { detail: ChatDetailT; panel: AirisPanel | null; revealed: Revealed | null; note: string | null; onReveal: (f: FieldName) => void }) {
  const left = useCountdown(revealed && revealed.chatId === detail.id ? revealed : null);
  const v = panel?.verification;
  const gate = !v ? (detail.verified ? "Account gate: Verified" : "Account gate: masked until verified")
    : !v.required ? "Account gate: no account change requested"
    : v.verified ? `Account gate: Verified (${v.passed} of ${v.of} checks, method Airis)` : "Account gate: masked until verified";
  const rows: { k: string; field: FieldName; masked: string; mono: boolean }[] = [
    { k: "Name", field: "name", masked: detail.customer.nameMasked, mono: false },
    { k: "NRIC", field: "nric", masked: detail.customer.nricMasked, mono: true },
    { k: "Phone", field: "phone", masked: detail.customer.phoneMasked, mono: true },
  ];
  const [open, setOpen] = useState(false);
  return (
    <section style={{ margin: "8px 16px 0", border: "1px solid var(--line)", background: "#fff", borderRadius: 12, fontSize: 13.5, maxHeight: "42vh", overflowY: "auto" }}>
      <button type="button" aria-expanded={open} aria-controls="customer-details-body" onClick={() => setOpen(!open)}
        style={{ width: "100%", minHeight: 44, display: "flex", alignItems: "center", gap: 8, border: 0, background: "transparent", padding: "0 12px", fontSize: 15, fontWeight: 700, color: "var(--ink)", textAlign: "left" }}>
        <span style={{ flex: 1, display: "inline-flex", alignItems: "center", gap: 8 }}>Customer Details · Protected <Lock /></span>
        <Chevron open={open} />
      </button>
      {note && <span role="status" style={{ display: "block", padding: "0 12px 8px", fontWeight: 700, color: "var(--status-watch-ink)" }}>{note}</span>}
      {open && (
        <div id="customer-details-body" style={{ padding: "0 12px 8px", display: "flex", flexDirection: "column", gap: 4 }}>
          <strong style={{ fontSize: 13.5 }}>{gate}</strong>
      {rows.map((r) => (
        <div key={r.field} style={{ display: "flex", gap: 14, alignItems: "baseline" }}>
          <span style={{ flex: "0 0 110px", color: "var(--ink-muted)" }}>{r.k}</span>
          <RevealButton chatId={detail.id} field={r.field} masked={r.masked} label={r.k.toLowerCase() === "nric" ? "NRIC" : r.k.toLowerCase()} revealed={revealed} onReveal={onReveal} mono={r.mono} size={13.5} />
          {revealed && revealed.chatId === detail.id && revealed.field === r.field && left > 0 && <StatusPill tone="info">Hides in {left} s</StatusPill>}
        </div>
      ))}
      <div style={{ display: "flex", gap: 14, alignItems: "baseline" }}>
        <span style={{ flex: "0 0 110px", color: "var(--ink-muted)" }}>Account</span>
        <span style={{ fontWeight: 600 }}>{detail.customer.account}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, alignItems: "center" }}>
        <span style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>Masked items show for 3 seconds when clicked, one at a time. Every reveal is audited.</span>
      </div>
        </div>
      )}
    </section>
  );
}
