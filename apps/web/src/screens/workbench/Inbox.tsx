import { useState } from "react";
import type { ChatSummaryT } from "../../api/types";
import { Avatar, StatusPill, sentenceCase, titleCase } from "../../ui";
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

type SectionDef = { key: string; label: string; empty: string; bg: string; ink: string; match: (c: ChatSummaryT, agentId: string) => boolean };

/** Sections follow the API's `section` field. Queued chats (no agent yet) wait in Kept Warm By AI. */
const SECTIONS: SectionDef[] = [
  { key: "active", label: "Active Chats", empty: "No active chats.", bg: "var(--status-ok-bg)", ink: "var(--status-ok-ink)", match: (c) => !c.queued && c.section === "active" },
  { key: "warm", label: "Kept Warm by AI", empty: "No chats kept warm.", bg: "#F1FAF5", ink: "var(--status-ok-ink)", match: (c) => c.queued || (c.section === "warm" && c.agentId !== null) },
  { key: "pulse", label: "Pulse Check", empty: "No chats waiting on a customer.", bg: "var(--status-watch-bg)", ink: "var(--status-watch-ink)", match: (c) => !c.queued && c.section === "pulse" },
  { key: "ended", label: "Ended Chats", empty: "No ended chats yet.", bg: "#4A4B4F", ink: "#fff", match: (c) => c.section === "ended" },
];

const metaFor = (c: ChatSummaryT, key: string): { text: string; watch: boolean } => {
  if (key === "warm") return { text: "Kept warm by Airis · Waiting for a free slot", watch: false };
  if (key === "pulse") return { text: "Waiting for customer · No chat slot used yet", watch: true };
  if (key === "ended") return { text: "Chat ended", watch: false };
  return { text: c.unread > 0 ? `${c.unread} unread` : "No unread messages", watch: false };
};

export function Inbox({ chats, selectedId, onSelect, agentId, maxSlots }: { chats: ChatSummaryT[] | null; selectedId: string | null; onSelect: (id: string) => void; agentId: string; maxSlots: number }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = (chats ?? []).filter((c) => !q || c.customerName.toLowerCase().includes(q));
  const used = (chats ?? []).filter((c) => !c.queued && c.section === "active" && c.agentId === agentId).length;
  return (
    <nav aria-label="My chats" className="wb-col" style={{ background: "#fff", borderRight: "1px solid var(--line)", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "12px 14px 8px", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 19, lineHeight: "26px", color: "var(--ink)" }}>My Chats</h1>
        <span style={{ color: "var(--ink-muted)", fontSize: 12.5, fontWeight: 600 }}>{sentenceCase(`Using ${used} of ${maxSlots} chat slots`)}</span>
      </div>
      <input aria-label="Search name or number" placeholder="Search name or number" value={query} onChange={(e) => setQuery(e.target.value)}
        style={{ margin: "0 14px 10px", border: "1.5px solid var(--ink)", borderRadius: 9, padding: "8px 12px", color: "var(--ink)", fontSize: 14, fontFamily: "inherit", background: "#fff" }} />
      {SECTIONS.map((s) => {
        const rows = shown.filter((c) => s.match(c, agentId));
        return (
          <div key={s.key}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 14px", fontWeight: 700, fontSize: 14, background: s.bg, color: s.ink }}>
              <span>{titleCase(s.label)}</span><span>{rows.length}</span>
            </div>
            {rows.length === 0 && <div style={{ padding: "12px 14px", color: "var(--ink-muted)", fontSize: 14 }}>{s.empty}</div>}
            {rows.map((c) => {
              const on = c.id === selectedId;
              const meta = metaFor(c, s.key);
              return (
                <button key={c.id} type="button" aria-pressed={on} onClick={() => onSelect(c.id)}
                  style={{ width: "100%", textAlign: "left", border: 0, borderBottom: "1px solid var(--line)", padding: "11px 14px", display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, background: on ? "var(--purple-100)" : "#fff", color: "var(--ink)" }}>
                  <Avatar initials={initialsOf(c.customerName)} size={40} />
                  <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 5 }}>
                    <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <strong style={{ fontSize: 16 }}>{c.customerName}</strong>
                      <span style={{ fontSize: 13, color: "var(--ink-muted)" }}>{c.lastMessage ? clock(c.lastMessage.sentAt) : clock(c.createdAt)}</span>
                    </span>
                    <span style={{ color: "var(--ink-muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.lastMessage?.text ?? ""}</span>
                    <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <StatusPill tone="neutral">WhatsApp</StatusPill>
                      {c.emotion && <StatusPill tone={emotionTone(c.emotion)}>{c.emotion}</StatusPill>}
                    </span>
                    <span style={{ background: meta.watch ? "var(--status-watch-bg)" : "var(--grey-100)", color: meta.watch ? "var(--status-watch-ink)" : "var(--ink-muted)", borderRadius: 9, padding: "6px 10px", fontSize: 13 }}>{meta.text}</span>
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}
