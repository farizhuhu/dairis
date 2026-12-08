import type { ArticulateResponse } from "@dairis/contracts";
import { Button } from "../../ui";
import { Check, Sparkle } from "./icons";
import type { ArticulateDim } from "./useArticulate";

const ROWS: Array<{ dim: ArticulateDim; label: string }> = [
  { dim: "language", label: "Language" },
  { dim: "tone", label: "Tone" },
  { dim: "level", label: "Level" },
];

/** One row of chips. Only one is chosen; the choices and their labels come from the API. */
function ChipRow({ label, choices, chosen, disabled, onPick }: { label: string; choices: Array<{ id: string; label: string }>; chosen: string; disabled: boolean; onPick: (id: string) => void }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <strong style={{ width: 70, fontSize: 13.5, color: "var(--ink)" }}>{label}</strong>
      <span role="radiogroup" aria-label={label} style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
        {choices.map((c) => {
          const on = c.id === chosen;
          return (
            <button key={c.id} type="button" role="radio" aria-checked={on} disabled={disabled && !on} onClick={() => onPick(c.id)}
              style={{ display: "inline-flex", alignItems: "center", gap: 4, minHeight: 32, borderRadius: 999, padding: "0 13px", fontFamily: "inherit", fontSize: 14, fontWeight: 600, cursor: disabled ? "wait" : "pointer", border: `1.5px solid ${on ? "var(--purple)" : "var(--purple-200)"}`, background: on ? "var(--purple)" : "#fff", color: on ? "#fff" : "var(--status-info-ink)" }}>
              {on && <Check size={13} />}{c.label}
            </button>
          );
        })}
      </span>
    </span>
  );
}

/**
 * The Articulate panel, just above the reply box (docs/articulate-button.md section 1). It renders the API's answer and nothing else:
 * the choices, the first picks, the hint, the rewrite and the offline note all come from the API.
 */
export function ArticulatePanel({ result, loading, error, busy, onPick, onUse, onKeep, onClose }: {
  result: ArticulateResponse | null; loading: boolean; error: string | null; busy: boolean;
  onPick: (dim: ArticulateDim, id: string) => void; onUse: (text: string) => void; onKeep: (draftHash: string) => void; onClose: () => void;
}) {
  return (
    <div role="group" aria-label="Articulate" style={{ border: "1.5px solid var(--purple-200)", background: "var(--purple-100)", borderRadius: 12, padding: "8px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 15, color: "var(--status-info-ink)" }}><Sparkle size={16} />Articulate</strong>
        {result && <span style={{ fontSize: 14, color: "var(--ink)" }}>{result.title}</span>}
        <Button variant="secondary" onClick={onClose} style={{ marginLeft: "auto", borderRadius: 999, padding: "0 14px", minHeight: 32 }}>Close</Button>
      </span>
      {result && ROWS.map((r) => (
        <ChipRow key={r.dim} label={r.label} choices={result.choices[r.dim]} chosen={result.options[r.dim]} disabled={loading} onPick={(id) => onPick(r.dim, id)} />
      ))}
      {result && <span style={{ fontSize: 13.5, color: "var(--ink)" }}>{result.hint}</span>}
      <div aria-live="polite" style={{ background: "#fff", border: "1px solid var(--purple-200)", borderRadius: 10, padding: "8px 12px", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        {loading || (!result && !error) ? (
          <span role="status" style={{ fontSize: 14, color: "var(--ink-muted)" }}>Writing the new version.</span>
        ) : error ? (
          <span role="status" style={{ fontSize: 14, color: "var(--status-watch-ink)" }}>{error}</span>
        ) : result && result.text ? (
          <>
            <span style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
              <strong style={{ fontSize: 13, color: "var(--status-info-ink)" }}>{`Suggested · ${result.label}`}</strong>
              <span data-articulate-text style={{ fontSize: 14.5, color: "var(--ink)", whiteSpace: "pre-wrap" }}>{result.text}</span>
            </span>
            <span style={{ display: "flex", flexDirection: "column", gap: 6, flex: "none" }}>
              <Button disabled={busy} onClick={() => onUse(result.text!)} style={{ borderRadius: 999, padding: "0 18px" }}>Use This Version</Button>
              <Button variant="secondary" disabled={busy} onClick={() => onKeep(result.draftHash)} style={{ borderRadius: 999, padding: "0 18px" }}>Keep Mine</Button>
            </span>
          </>
        ) : result ? (
          <>
            <span role="status" style={{ flex: "1 1 260px", fontSize: 14, color: "var(--status-watch-ink)" }}>{result.note}</span>
            <Button variant="secondary" disabled={busy} onClick={() => onKeep(result.draftHash)} style={{ borderRadius: 999, padding: "0 18px" }}>Keep Mine</Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
