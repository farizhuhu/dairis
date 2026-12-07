import { useState, type ReactNode } from "react";
import type { ChatSummaryT } from "../../api/types";
import { Avatar, StatusPill, sentenceCase, titleCase } from "../../ui";
import { ChannelIcon, Chevron, Search, SentimentIcon, Sparkle, channelName } from "./icons";
import { StateMessage } from "./StateMessage";
import { emotionTone } from "./tone";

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

export function Inbox({ chats, error, onRetry, selectedId, onSelect, agentId, maxSlots, usedSlots }: { chats: ChatSummaryT[] | null; error: string | null; onRetry: () => void; selectedId: string | null; onSelect: (id: string) => void; agentId: string; maxSlots: number; usedSlots: number }) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const q = query.trim().toLowerCase();
  const shown = (chats ?? []).filter((c) => !q || c.customerName.toLowerCase().includes(q));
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
      {chats === null && !error && <StateMessage dark kind="loading" title="Loading Chats" text="One moment." />}
      {chats === null && error && <StateMessage dark kind="error" title="Could Not Load Chats" text="The Airis API did not answer." onRetry={onRetry} />}
      {chats !== null && SECTIONS.map((s) => {
        const rows = shown.filter((c) => s.match(c, agentId));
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
                  const meta = metaFor(c, s.key);
                  const sub = on ? "#F2F0FF" : "var(--on-chrome-2)";
                  return (
                    <button key={c.id} type="button" aria-pressed={on} onClick={() => onSelect(c.id)} className={on ? "wb-row wb-row-on" : "wb-row"}
                      style={{ width: "100%", textAlign: "left", border: 0, borderBottom: "1px solid var(--chrome-line)", padding: "11px 14px", display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, background: on ? "var(--purple)" : "transparent", color: "var(--on-chrome)" }}>
                      <Avatar initials={initialsOf(c.customerName)} size={40} />
                      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 5 }}>
                        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <strong style={{ fontSize: 16, color: "#fff" }}>{c.customerName}</strong>
                          <span style={{ fontSize: 12.5, color: on ? "#F2F0FF" : "var(--on-chrome-3)", fontVariantNumeric: "tabular-nums" }}>{c.lastMessage ? clock(c.lastMessage.sentAt) : clock(c.createdAt)}</span>
                        </span>
                        <span style={{ color: sub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.lastMessage?.text ?? ""}</span>
                        <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          <StatusPill tone="neutral"><ChannelIcon channel={c.channel} size={12} />{channelName(c.channel)}</StatusPill>
                          {c.emotion && <StatusPill tone={emotionTone(c.emotion)}><SentimentIcon emotion={c.emotion} />{c.emotion}</StatusPill>}
                          {c.unread > 0 && (
                            <span title={`${c.unread} unread`} style={{ marginLeft: "auto", minWidth: 22, height: 22, borderRadius: 999, background: "#fff", color: "#3B2A99", fontWeight: 700, fontSize: 13, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 7px" }}>
                              {c.unread}<span className="sr-only"> unread</span>
                            </span>
                          )}
                        </span>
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
