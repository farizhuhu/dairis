import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AirisPanel } from "@dairis/contracts";
import type { ChatDetailT, ChatMessageT, CloseReason, FieldName } from "../../api/types";
import { Avatar, Button, StatusPill } from "../../ui";
import { CustomerDetails } from "./CustomerDetails";
import { RevealButton } from "./RevealButton";
import { clock, initialsOf } from "./Inbox";
import { initialCloseReason, sendPayloadFor } from "./actions";
import { emotionTone } from "./tone";
import { blockReasonLabel } from "./labels";
import type { Loadable, Revealed } from "./useWorkbench";

const REASONS: { id: CloseReason; label: string }[] = [
  { id: "resolved", label: "Resolved" },
  { id: "pending_technician", label: "Pending Technician" },
  { id: "pending_delivery", label: "Pending Delivery" },
  { id: "abuse_policy", label: "Abuse Policy" },
];

function Bubble({ m }: { m: ChatMessageT }) {
  const time = clock(m.sentAt);
  if (m.sender === "customer") {
    return (
      <div style={{ alignSelf: "flex-start", maxWidth: "80%", background: "#fff", border: "1.5px solid var(--line)", borderRadius: 14, padding: "9px 14px" }}>
        {m.text}
        <span style={{ display: "block", fontSize: 12, color: "var(--ink-muted)", marginTop: 2 }}>{[m.tag, time].filter(Boolean).join(" ")}</span>
      </div>
    );
  }
  if (m.sender === "airis") {
    return (
      <div style={{ alignSelf: "stretch", margin: "0 3%", background: "var(--status-watch-bg)", border: "1.5px dashed #E0A526", borderRadius: 14, padding: "9px 14px" }}>
        <span style={{ fontWeight: 700, fontSize: 13, display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 3, color: "var(--status-watch-ink)" }}><span>{m.tag ?? "Airis"}</span><span>{time}</span></span>
        {m.text}
      </div>
    );
  }
  return (
    <div style={{ alignSelf: "flex-end", maxWidth: "80%", display: "flex", flexDirection: "column", gap: 3, alignItems: "flex-end" }}>
      <div style={{ background: "var(--purple)", color: "#fff", borderRadius: 14, padding: "9px 14px" }}>{m.text}</div>
      <span style={{ fontSize: 13, color: "var(--status-info-ink)", fontWeight: 600 }}>{[m.tag, time].filter(Boolean).join(" ")}</span>
    </div>
  );
}

export function Conversation(props: {
  detail: ChatDetailT; panel: Loadable<AirisPanel>; revealed: Revealed | null; revealNote: string | null; actionNote: string | null; busy: boolean; agentName: string;
  onReveal: (f: FieldName) => void; onSend: (text: string, useRewrite?: boolean) => void; onAct: (t: "verify_identity" | "pulse_check") => void; onClose: (r: CloseReason) => void;
}) {
  const { detail, panel, revealed, revealNote, actionNote, busy, agentName, onReveal, onSend, onAct, onClose } = props;
  const p = panel.data;
  const [text, setText] = useState("");
  const [picking, setPicking] = useState(false);
  const [reason, setReason] = useState<CloseReason | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // Pre-fill the composer with the API's draft for the next step.
  useEffect(() => { setText(p?.agentDraft ?? ""); setPicking(false); }, [detail.id, p?.step, p?.agentDraft]);
  // Follow the newest message, but only when the agent was already at the bottom (or just opened the chat).
  const atBottom = useRef(true);
  const lastChat = useRef(detail.id);
  const onThreadScroll = () => { const el = scroller.current; if (el) atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; };
  const tagSig = detail.messages.map((m) => m.tag ?? "").join("|");
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (lastChat.current !== detail.id) { lastChat.current = detail.id; atBottom.current = true; }
    if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [detail.id, detail.messages.length, tagSig, p?.block, revealNote, actionNote, p?.closed]);

  const closed = !!p?.closed || detail.section === "ended";
  const waiting = detail.agentId === null;
  const label = p?.nextAgentAction ?? null;
  const canType = !closed && !waiting;

  const runNext = () => {
    if (!label || !p) return;
    if (label === "Verify Identity") onAct("verify_identity");
    else if (label === "Close Chat") { setReason(initialCloseReason(p)); setPicking((v) => !v); }
    else { const out = sendPayloadFor(label, p, text); if (out) onSend(out.text, out.useRewrite); }
  };

  const strip = closed ? p?.closed?.label ?? "Chat ended" : waiting ? "Kept warm by Airis · Waiting for a free slot" : null;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div style={{ padding: "10px 16px", background: "#F0F1F6", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <Avatar initials={initialsOf(detail.customerName)} size={40} />
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
          <span style={{ fontSize: 19, lineHeight: "26px" }}>
            <RevealButton chatId={detail.id} field="name" masked={detail.customer.nameMasked} label="customer name" revealed={revealed} onReveal={onReveal} size={19} />
          </span>
          <span style={{ fontSize: 14, color: "var(--ink-muted)" }}>WhatsApp · <RevealButton chatId={detail.id} field="phone" masked={detail.customer.phoneMasked} label="phone number" revealed={revealed} onReveal={onReveal} size={14} /></span>
        </span>
        <span style={{ textAlign: "right", fontSize: 13, color: "var(--ink-muted)", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
          Emotion
          {(p?.emotion ?? detail.emotion) ? <StatusPill tone={emotionTone(p?.emotion ?? detail.emotion)}>{p?.emotion ?? detail.emotion}</StatusPill> : <span>Not read yet</span>}
        </span>
      </div>
      <div style={{ display: "flex", gap: 8, padding: "8px 16px 0", flexWrap: "wrap" }}>
        {!waiting && <StatusPill tone="watch">Assigned to {agentName} · Daisy Queue: General</StatusPill>}
        {strip && <StatusPill tone={closed ? "neutral" : "ok"}>{strip}</StatusPill>}
      </div>
      <CustomerDetails detail={detail} panel={p} revealed={revealed} note={revealNote} onReveal={onReveal} />
      <div ref={scroller} onScroll={onThreadScroll} className="wb-col" aria-live="polite" style={{ flex: "1 1 0", minHeight: 120, padding: "10px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
        {detail.messages.map((m) => <Bubble key={m.id} m={m} />)}
      </div>
      {p?.block && (
        <div role="alert" style={{ margin: "0 16px 8px", border: "1.5px solid var(--status-critical-bg)", background: "var(--status-alert-bg)", borderRadius: 14, padding: "8px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
          <strong style={{ color: "var(--status-alert-ink)", fontSize: 15, display: "flex", gap: 8, alignItems: "center" }}>
            <StatusPill tone="critical" blink>Message Blocked</StatusPill>
            {blockReasonLabel(p.block.reason)}
          </strong>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 200px", border: "1px solid var(--status-critical-bg)", borderRadius: 10, padding: "6px 10px", background: "#fff", fontSize: 13.5 }}>
              <strong style={{ display: "block", fontSize: 12, color: "var(--ink-muted)" }}>Original</strong>{p.block.original}
            </div>
            <div style={{ flex: "1 1 200px", border: "1px solid var(--purple)", borderRadius: 10, padding: "6px 10px", background: "#fff", fontSize: 13.5 }}>
              <strong style={{ display: "block", fontSize: 12, color: "var(--status-info-ink)" }}>Articulator AI Rewrite</strong>{p.block.rewrite}
            </div>
          </div>
        </div>
      )}
      <div style={{ borderTop: "1px solid var(--line)", background: "#fff", padding: "10px 16px", display: "flex", flexDirection: "column", gap: 8, position: "relative" }}>
        <textarea aria-label="Reply" value={closed ? "" : text} disabled={!canType || busy} rows={2}
          placeholder={closed ? "Chat closed." : waiting ? "Waiting for a free slot." : "Type a reply"}
          onChange={(e) => setText(e.target.value)}
          style={{ minHeight: 62, boxSizing: "border-box", border: "1.5px solid var(--ink)", borderRadius: 9, padding: "9px 12px", color: "var(--ink)", fontFamily: "inherit", fontSize: 15, resize: "none", background: canType ? "#fff" : "var(--grey-100)" }} />
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: actionNote ? "var(--status-watch-ink)" : "var(--ink-muted)" }}>
            {actionNote ?? (panel.state === "unavailable" ? "Not available yet" : "The simulator plays the customer side.")}
          </span>
          {canType && label !== "Send" && text.trim() && <Button variant="secondary" disabled={busy} onClick={() => onSend(text)} style={{ borderRadius: 999 }}>Send</Button>}
          {canType && label && <Button disabled={busy} onClick={runNext} style={{ borderRadius: 999, padding: "0 22px" }}>{label}</Button>}
        </div>
        {picking && (
          <div role="menu" aria-label="Close reason" style={{ position: "absolute", right: 16, bottom: 64, zIndex: 10, background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: 8, boxShadow: "0 12px 32px rgba(32,20,90,0.18)", display: "flex", flexDirection: "column", gap: 4, minWidth: 220 }}>
            <span style={{ fontSize: 13, color: "var(--ink-muted)", padding: "2px 8px" }}>Choose the close reason</span>
            {REASONS.map((r) => (
              <button key={r.id} type="button" role="menuitemradio" aria-checked={reason === r.id} onClick={() => setReason(r.id)}
                style={{ textAlign: "left", minHeight: 40, border: 0, borderRadius: 8, background: reason === r.id ? "var(--purple-100)" : "transparent", color: "var(--ink)", padding: "0 10px", fontSize: 15, fontWeight: 600 }}>
                {r.label}
              </button>
            ))}
            <Button disabled={!reason || busy} onClick={() => { if (!reason) return; setPicking(false); onClose(reason); }} style={{ borderRadius: 999 }}>Confirm Close</Button>
          </div>
        )}
      </div>
    </div>
  );
}
