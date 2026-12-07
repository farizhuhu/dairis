import { useEffect, useState } from "react";
import "./workbench.css";
import { useSession } from "../../api/session";
import { useEventStream } from "../../api/events";
import { navigate } from "../../router";
import { ScreenHeader } from "../../shell/ScreenHeader";
import { ApiBarConnected } from "../../shell/ApiBarConnected";
import { AirisColumn } from "./AirisColumn";
import { Conversation } from "./Conversation";
import { Inbox } from "./Inbox";
import { useWorkbench } from "./useWorkbench";

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

function StatusControl({ available, since, busy, onToggle }: { available: boolean; since: number; busy: boolean; onToggle: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!available) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [available]);
  return (
    <button type="button" aria-pressed={available} disabled={busy} onClick={onToggle}
      style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, border: "1px solid var(--purple-200)", borderRadius: 999, padding: "4px 16px", fontWeight: 700, fontSize: 14, background: available ? "var(--status-ok-bg)" : "var(--status-neutral-bg)", color: available ? "var(--status-ok-ink)" : "var(--status-neutral-ink)" }}>
      <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: "50%", background: available ? "var(--status-ok-strong)" : "#6B6C6E" }} />
      {available ? "Available" : "Offline · Go Available"}
      {available && <span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{mmss(Math.max(0, Math.floor((now - since) / 1000)))}</span>}
    </button>
  );
}

export function Workbench() {
  const session = useSession();
  useEffect(() => { if (!session) navigate("/"); }, [session]);
  if (!session) return null;
  return <Screen agentId={session.agentId} agentName={session.agentName} token={session.token} />;
}

function Screen({ agentId, agentName, token }: { agentId: string; agentName: string; token: string }) {
  const wb = useWorkbench(agentId);
  const stream = useEventStream(token, agentId, wb.onEvent);
  const { detail, panel, journey } = wb;

  // After a reconnect, catch up on anything missed.
  const { refreshAll } = wb;
  useEffect(() => { if (stream === "open") refreshAll(); }, [stream, refreshAll]);

  const available = wb.agent.status === "available";
  return (
    <div className="wb-root">
      <ScreenHeader>
        <StatusControl available={available} since={wb.agent.since} busy={wb.busy} onToggle={wb.toggleStatus} />
      </ScreenHeader>
      <div className="wb-body">
        <Inbox chats={wb.chats} selectedId={wb.selectedId} onSelect={wb.select} agentId={agentId} maxSlots={wb.agent.maxSlots} usedSlots={wb.agent.usedSlots} />
        <main className="wb-main">
          {!wb.selectedId || !detail.data ? (
            <div style={{ margin: "auto", padding: 32, textAlign: "center", color: "var(--ink-muted)", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, maxWidth: 420 }}>
              <svg aria-hidden="true" width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#5D3FD3" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h16v11H9l-5 4z" /></svg>
              <strong style={{ fontSize: 21, color: "var(--ink)" }}>{wb.selectedId ? "Opening the Chat" : available ? "Waiting for a Chat" : "You Are Offline"}</strong>
              <span>{wb.selectedId ? "One moment while the chat loads." : available ? "Airis starts reading and checking as soon as a chat is assigned." : "Set your status to Available and the chat simulator starts sending WhatsApp chats to your list."}</span>
            </div>
          ) : (
            <Conversation detail={detail.data} panel={panel} revealed={wb.revealed} revealNote={wb.revealNote} actionNote={wb.actionNote} busy={wb.busy} agentName={agentName.split(" ")[0]}
              onReveal={wb.reveal} onSend={wb.send} onAct={wb.act} onClose={wb.close} />
          )}
        </main>
        <AirisColumn chatSelected={!!wb.selectedId} panel={panel} journey={journey} />
      </div>
      <ApiBarConnected stream={stream} />
    </div>
  );
}
