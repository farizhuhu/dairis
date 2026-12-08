import { useRef } from "react";
import type { ChatDetailT } from "../../api/types";
import { timeLabel } from "../shared/load";
import { TurnArrow } from "./TurnArrow";

type Side = "agent" | "customer";
const OPTIONS: { side: Side; label: string }[] = [{ side: "agent", label: "Agent" }, { side: "customer", label: "Customer" }];

/**
 * Waiting for Agent / Waiting for Customer (docs/waiting-switch.md). The checked option is the API's `waitingOn`; a click asks the API
 * to change it. Nothing here works out whose turn it is. Arrow keys move between the options, as in any radio group.
 */
export function WaitingSwitch({ waitingOn, setAt, busy, note, onSet }: { waitingOn: ChatDetailT["waitingOn"]; setAt: string | null; busy: boolean; note: string | null; onSet: (on: Side) => void }) {
  const refs = useRef<Record<Side, HTMLButtonElement | null>>({ agent: null, customer: null });
  if (!waitingOn) return null;
  const choose = (side: Side) => { if (!busy && side !== waitingOn) onSet(side); };
  const onKey = (e: React.KeyboardEvent, side: Side) => {
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!next) return;
    e.preventDefault();
    const target = OPTIONS[(OPTIONS.findIndex((o) => o.side === side) + next + OPTIONS.length) % OPTIONS.length].side;
    refs.current[target]?.focus();
    choose(target);
  };
  return (
    <span data-waiting-switch style={{ flex: "none", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
      <span role="radiogroup" aria-label="Waiting for" aria-busy={busy} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <span aria-hidden="true" style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)" }}>Waiting for</span>
        {OPTIONS.map(({ side, label }) => {
          const on = waitingOn === side;
          const fill = on ? (side === "agent" ? "var(--purple)" : "#E3E3E8") : "#fff";
          return (
            <button key={side} ref={(el) => { refs.current[side] = el; }} type="button" role="radio" aria-checked={on} aria-disabled={busy} tabIndex={on ? 0 : -1}
              onClick={() => choose(side)} onKeyDown={(e) => onKey(e, side)}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 34, borderRadius: 999, padding: "0 12px 0 8px", fontFamily: "inherit", fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", cursor: busy ? "default" : "pointer", opacity: busy ? 0.7 : 1, border: `1.5px solid ${on && side === "agent" ? "var(--purple)" : on ? "#C9C9D1" : "var(--purple-200)"}`, background: fill, color: on && side === "agent" ? "#fff" : "var(--ink)" }}>
              <span aria-hidden="true" style={{ display: "inline-flex" }}><TurnArrow waitingOn={side} size={16} /></span>
              {label}
            </button>
          );
        })}
      </span>
      {setAt && <span data-waiting-caption style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>{`Set by you at ${timeLabel(setAt)} · Until the next message`}</span>}
      {note && <span role="alert" style={{ fontSize: 12.5, color: "var(--status-watch-ink)" }}>{note}</span>}
    </span>
  );
}
