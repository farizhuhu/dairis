import { useEffect, useState, type ReactNode } from "react";
import type { ChatSummaryT } from "../../api/types";
import { StatusPill, sentenceCase, titleCase } from "../../ui";
import { ChannelIcon, Chevron, Search, Sparkle, channelName } from "./icons";
import { StateMessage } from "./StateMessage";
import { emotionTone } from "./tone";
import { MoodAvatar } from "./MoodAvatar";
import { waitLabel, waitShort } from "./waitLabel";
import { REPLY_HINT, replyText } from "./replyLabel";
import { TurnArrow } from "./TurnArrow";
import { timeLabel } from "../shared/load";

export const initialsOf = (name: string) => {
  const parts = name.split(/\s+/).map((p) => p.replace(/[^A-Za-z]/g, "")).filter(Boolean);
  if (!parts.length) return "··";
  return ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
};

export const clock = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: false });
};

type SectionDef = { key: string; label: string; empty: string; icon: ReactNode; match: (c: ChatSummaryT, agentId: string) => boolean };

/** Sections follow the API's `section` field. Queued chats (no agent yet) wait in Kept Warm By AI. */
const dot = (c: string) => <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: c, flex: "none" }} />;
const SECTIONS: SectionDef[] = [
  { key: "active", label: "Active Chats", empty: "No active chats.", icon: dot("#7FD6A4"), match: (c) => !c.queued && c.section === "active" },
  { key: "warm", label: "Kept Warm by AI", empty: "No chats kept warm.", icon: <Sparkle size={13} />, match: (c) => c.queued || (c.section === "warm" && c.agentId !== null) },
  { key: "pulse", label: "Pulse Check", empty: "No chats waiting on a customer.", icon: dot("#F2C14E"), match: (c) => !c.queued && c.section === "pulse" },
  { key: "ended", label: "Ended Chats", empty: "No ended chats yet.", icon: dot("#B7B3D6"), match: (c) => c.section === "ended" },
];

const metaFor = (c: ChatSummaryT, key: string): string | null => {
  if (key === "warm") return "Kept warm by Airis · Waiting for a free slot";
  if (key === "pulse") return "Waiting for customer";
  if (key === "ended") return "Chat ended";
  return null;
};

type Filter = "all" | "agent" | "customer";
const FILTERS: { key: Filter; label: string; arrow?: "agent" | "customer" }[] = [
  { key: "all", label: "All" },
  { key: "agent", label: "Waiting on Agent", arrow: "agent" },
  { key: "customer", label: "Waiting on Customer", arrow: "customer" },
];

/** m:ss from a number of seconds. */
export const mmss = (seconds: number) => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, Math.floor(seconds)) % 60).padStart(2, "0")}`;
const secondsSince = (iso: string, now: number) => Math.max(0, Math.floor((now - Date.parse(iso)) / 1000));
const secondsUntil = (iso: string, now: number) => Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000));

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return now;
}

/** Under the face: the m:ss counter while the chat waits on the agent; the amber pill from overdue on. The level is the API's. */
function WaitTimer({ c, on }: { c: ChatSummaryT; on: boolean }) {
  const now = useNow();
  if (c.waitingOn !== "agent" || !c.waitingSince) return null;
  const secs = secondsSince(c.waitingSince, now);
  return (
    <span data-wait-timer data-level={c.waitLevel ?? "ok"} style={{ display: "flex", justifyContent: "center", fontSize: 13, color: on ? "#fff" : "var(--on-chrome-2)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
      {c.waitLevel === "overdue" ? <StatusPill tone="watch">{waitShort(secs)}</StatusPill>
        : c.waitLevel === "critical" ? <span className="blink-amber wb-wait-critical">{waitShort(secs)}</span>
        : mmss(secs)}
    </span>
  );
}

/**
 * The row's bottom line keeps only the details; the turn arrow beside the name says whose turn it is.
 * The reply speed is the API's customerReplySec; the reminder text counts down from the API's timestamps. No details, no line.
 */
function WaitStatus({ c, on }: { c: ChatSummaryT; on: boolean }) {
  const now = useNow();
  if (!c.waitingOn) return null;
  const ink = on ? "#fff" : "var(--on-chrome-2)";
  const replies = replyText(c.customerReplySec);
  const r = c.waitingOn === "customer" ? c.reminders : null;
  const reminder = r && r.sent > 0 ? `Reminder ${r.sent} of ${r.of}${r.closesAt ? ` · Closes in ${mmss(secondsUntil(r.closesAt, now))}` : ""}` : null;
  if (!replies && !reminder) return null;
  return (
    <span data-wait={c.waitingOn} style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 13, color: ink }}>
      {replies && <span title={REPLY_HINT}>{replies}</span>}
      {reminder && <span data-reminder style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{reminder}</span>}
    </span>
  );
}

export function Inbox({ chats, error, onRetry, selectedId, onSelect, agentId, maxSlots, usedSlots }: { chats: ChatSummaryT[] | null; error: string | null; onRetry: () => void; selectedId: string | null; onSelect: (id: string) => void; agentId: string; maxSlots: number; usedSlots: number }) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<Filter>("all");
  const q = query.trim().toLowerCase();
  const shown = (chats ?? []).filter((c) => !q || c.customerName.toLowerCase().includes(q));
  // Counts cover every chat that is not ended. Ended Chats always shows, whatever the filter.
  const live = (chats ?? []).filter((c) => c.section !== "ended");
  const counts: Record<Filter, number> = { all: live.length, agent: live.filter((c) => c.waitingOn === "agent").length, customer: live.filter((c) => c.waitingOn === "customer").length };
  return (
    <nav aria-label="My chats" className="wb-col on-dark" style={{ background: "var(--chrome)", color: "var(--on-chrome)", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "14px 14px 8px", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 20, lineHeight: "26px", color: "var(--on-chrome)" }}>My Chats</h1>
        <span style={{ color: "var(--on-chrome-3)", fontSize: 12.5, fontWeight: 600 }}>{sentenceCase(`Using ${usedSlots} of ${maxSlots} chat slots`)}</span>
      </div>
      <label style={{ margin: "0 14px 10px", display: "flex", alignItems: "center", gap: 8, background: "var(--chrome-2)", border: "1px solid var(--chrome-line)", borderRadius: 10, padding: "0 12px", color: "var(--on-chrome-3)" }}>
        <Search />
        <input className="wb-search" aria-label="Search name or number" placeholder="Search name or number" value={query} onChange={(e) => setQuery(e.target.value)}
          style={{ flex: 1, minWidth: 0, border: 0, background: "transparent", padding: "9px 0", color: "var(--on-chrome)", fontSize: 14, fontFamily: "inherit", outline: "none" }} />
      </label>
      {chats !== null && (
        <div role="group" aria-label="Filter Chats" style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "0 14px 10px" }}>
          {FILTERS.map((f) => {
            const on = filter === f.key;
            return (
              <button key={f.key} type="button" aria-pressed={on} onClick={() => setFilter(f.key)}
                style={{ minHeight: 34, borderRadius: 999, border: `1px solid ${on ? "var(--purple)" : "var(--chrome-line)"}`, background: on ? "var(--purple)" : "var(--chrome-2)", color: on ? "#fff" : "var(--on-chrome-2)", padding: "0 12px", fontSize: 13, fontWeight: 700, fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 6 }}>
                {f.arrow && <TurnArrow waitingOn={f.arrow} plain size={16} />}
                {f.label} ({counts[f.key]})
              </button>
            );
          })}
        </div>
      )}
      {chats === null && !error && <StateMessage dark kind="loading" title="Loading Chats" text="One moment." />}
      {chats === null && error && <StateMessage dark kind="error" title="Could Not Load Chats" text="The Airis API did not answer." onRetry={onRetry} />}
      {chats !== null && SECTIONS.map((s) => {
        const rows = shown.filter((c) => s.match(c, agentId) && (s.key === "ended" || filter === "all" || c.waitingOn === filter));
        const open = !collapsed[s.key];
        return (
          <div key={s.key}>
            <button type="button" aria-expanded={open} aria-controls={`inbox-${s.key}`} onClick={() => setCollapsed({ ...collapsed, [s.key]: open })}
              style={{ width: "100%", minHeight: 44, display: "flex", alignItems: "center", gap: 8, border: 0, borderTop: "1px solid var(--chrome-line)", padding: "0 14px", fontWeight: 700, fontSize: 15, background: "var(--chrome-2)", color: "var(--on-chrome)", textAlign: "left" }}>
              {s.icon}
              <span style={{ flex: 1 }}>{titleCase(s.label)} ({rows.length})</span>
              <Chevron open={open} />
            </button>
            {open && (
              <div id={`inbox-${s.key}`}>
                {rows.length === 0 && <div style={{ padding: "12px 14px", color: "var(--on-chrome-3)", fontSize: 14 }}>{s.empty}</div>}
                {rows.map((c) => {
                  const on = c.id === selectedId;
                  const meta = c.waitingOn ? null : metaFor(c, s.key);
                  const sub = on ? "#F2F0FF" : "var(--on-chrome-2)";
                  return (
                    <button key={c.id} type="button" data-chat-id={c.id} aria-pressed={on} onClick={() => onSelect(c.id)} className={on ? "wb-row wb-row-on" : "wb-row"}
                      style={{ width: "100%", textAlign: "left", border: 0, borderBottom: "1px solid var(--chrome-line)", padding: "11px 14px", display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, background: on ? "var(--purple)" : "transparent", color: "var(--on-chrome)" }}>
                      <span style={{ flex: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                        <MoodAvatar key={c.id} chatId={c.id} emotion={c.emotion} height={40} decorative critical={emotionTone(c.emotion) === "critical"} />
                        <WaitTimer c={c} on={on} />
                      </span>
                      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 5 }}>
                        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <span style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 6 }}>
                            <strong style={{ fontSize: 16, color: "#fff", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.customerName}</strong>
                            <TurnArrow waitingOn={c.waitingOn} />
                          </span>
                          <span data-row-time style={{ flex: "none", whiteSpace: "nowrap", fontSize: 12.5, color: on ? "#F2F0FF" : "var(--on-chrome-3)", fontVariantNumeric: "tabular-nums" }}>{timeLabel(c.lastMessage ? c.lastMessage.sentAt : c.createdAt)}</span>
                        </span>
                        <span style={{ color: sub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.lastMessage?.text ?? ""}</span>
                        <span style={{ display: "flex", gap: 6, flexWrap: "nowrap", alignItems: "center" }}>
                          <StatusPill tone="neutral"><ChannelIcon channel={c.channel} size={12} />{channelName(c.channel)}</StatusPill>
                          {c.unread > 0 && (
                            <span data-unread title={`${c.unread} unread`} style={{ minWidth: 22, height: 22, borderRadius: 999, background: "#fff", color: "#3B2A99", fontWeight: 700, fontSize: 13, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 7px" }}>
                              {c.unread}<span className="sr-only"> unread</span>
                            </span>
                          )}
                        </span>
                        <WaitStatus c={c} on={on} />
                        {meta && <span style={{ background: on ? "rgba(255,255,255,0.18)" : "var(--chrome-3)", color: on ? "#fff" : "var(--on-chrome-2)", borderRadius: 9, padding: "5px 10px", fontSize: 13 }}>{meta}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
