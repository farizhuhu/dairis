import type { ArticulatorCheck, ArticulatorStyle } from "@dairis/contracts";
import { Button, StatusPill, type Tone } from "../../ui";
import { Check, Sparkle } from "./icons";

const CHIP_LABEL: Record<ArticulatorStyle, string> = { simpler: "Simpler", warmer: "Warmer", shorter: "Shorter", bm: "Bahasa Malaysia" };
const FIT_TONE: Record<ArticulatorCheck["fit"], Tone> = { easy: "ok", bit_technical: "watch", hard: "alert" };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The API's note with each hard word it names underlined in amber. The words and the note come from the API. */
function NoteText({ note, hardWords }: { note: string; hardWords: string[] }) {
  if (!hardWords.length) return <>{note}</>;
  const parts = note.split(new RegExp(`(“(?:${hardWords.map(escape).join("|")})”)`));
  return <>{parts.map((p, i) => (i % 2 === 1
    ? <span key={i} style={{ textDecoration: "underline dotted var(--status-watch-strong)", textDecorationThickness: 2, textUnderlineOffset: 3, fontWeight: 700 }}>{p}</span>
    : <span key={i}>{p}</span>))}</>;
}

/**
 * Articulator AI strip, just above the reply box. It renders the draft check and nothing else: the fit, the label, the note,
 * the versions and the recommended chip all come from the API. The selected chip is the only state kept here.
 */
export function ArticulatorStrip({ a, selected, busy, onSelect, onUse, onKeep }: {
  a: ArticulatorCheck; selected: ArticulatorStyle | null; busy: boolean;
  onSelect: (s: ArticulatorStyle) => void; onUse: (s: ArticulatorStyle, text: string) => void; onKeep: () => void;
}) {
  const box = { border: "1.5px solid var(--purple-200)", background: "var(--purple-100)", borderRadius: 12, padding: "8px 12px", display: "flex", flexDirection: "column" as const, gap: 8 };
  const title = <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 15, color: "var(--status-info-ink)" }}><Sparkle size={16} />Articulator AI</strong>;
  const pill = <StatusPill tone={FIT_TONE[a.fit]}>{a.fit === "easy" ? <><Check size={13} />{a.label}</> : a.label}</StatusPill>;
  if (a.fit === "easy") {
    return (
      <div role="group" aria-label="Articulator AI" style={{ ...box, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        {title}{pill}
        <span style={{ fontSize: 14, color: "var(--ink)" }}>{a.note}</span>
      </div>
    );
  }
  const version = a.versions.find((v) => v.style === selected) ?? null;
  return (
    <div role="group" aria-label="Articulator AI" style={box}>
      <span style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        {title}{pill}
        <span role="radiogroup" aria-label="Writing Style" style={{ marginLeft: "auto", display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          {a.versions.map((v) => {
            const on = v.style === selected;
            return (
              <button key={v.style} type="button" role="radio" aria-checked={on} onClick={() => onSelect(v.style)}
                style={{ display: "inline-flex", alignItems: "center", gap: 4, minHeight: 34, borderRadius: 999, padding: "0 14px", fontFamily: "inherit", fontSize: 14, fontWeight: 600, border: `1.5px solid ${on ? "var(--purple)" : "var(--purple-200)"}`, background: on ? "var(--purple)" : "#fff", color: on ? "#fff" : "var(--status-info-ink)" }}>
                {on && <Check size={13} />}{CHIP_LABEL[v.style]}
              </button>
            );
          })}
        </span>
      </span>
      <span style={{ fontSize: 14, color: "var(--ink)" }}><NoteText note={a.note} hardWords={a.hardWords} /></span>
      {version && (
        <div style={{ background: "#fff", border: "1px solid var(--purple-200)", borderRadius: 10, padding: "8px 12px", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
            <strong style={{ fontSize: 13, color: "var(--status-info-ink)" }}>{`Suggested · ${CHIP_LABEL[version.style]}`}</strong>
            <span style={{ fontSize: 14.5, color: "var(--ink)" }}>{version.text}</span>
          </span>
          <span style={{ display: "flex", flexDirection: "column", gap: 6, flex: "none" }}>
            <Button disabled={busy} onClick={() => onUse(version.style, version.text)} style={{ borderRadius: 999, padding: "0 18px" }}>Use This Version</Button>
            <Button variant="secondary" disabled={busy} onClick={onKeep} style={{ borderRadius: 999, padding: "0 18px" }}>Keep Mine</Button>
          </span>
        </div>
      )}
      {!version && (
        <span><Button variant="secondary" disabled={busy} onClick={onKeep} style={{ borderRadius: 999, padding: "0 18px" }}>Keep Mine</Button></span>
      )}
    </div>
  );
}
