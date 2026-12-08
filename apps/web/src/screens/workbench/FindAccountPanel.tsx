import { useEffect, useRef, useState } from "react";
import { searchAccounts } from "../../api/client";
import type { AccountMatchT, AccountSearchResponseT, SearchTypeT } from "../../api/types";
import { StatusPill } from "../../ui";
import { Check, Lock, Search, Sparkle } from "./icons";
import { RELATION_PILL, SEARCH_TYPES, detectedCaption, highlightedType, matchHeading, noMatchText } from "./inquiryView";

const chip = (on: boolean, solid: boolean) => ({
  display: "inline-flex", alignItems: "center", gap: 4, minHeight: 32, padding: "2px 12px", borderRadius: 999, fontSize: 13, fontWeight: 600, fontFamily: "inherit", cursor: "pointer",
  border: `1.5px solid ${on ? "var(--purple)" : "var(--line)"}`, background: on ? (solid ? "var(--purple)" : "var(--purple-100)") : "#fff", color: on ? (solid ? "#fff" : "var(--purple)") : "var(--ink)",
}) as const;

const X = () => <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>;

function MatchCard({ m, topics, nextNumber, topic, onTopic, onAdd, onOpen, adding, error }: {
  m: AccountMatchT; topics: string[]; nextNumber: number; topic: string | null; onTopic: (t: string) => void; onAdd: () => void; onOpen: (n: number) => void; adding: boolean; error: string | null;
}) {
  const pill = RELATION_PILL[m.relation];
  return (
    <section aria-label={m.accountName} style={{ border: "1.5px solid var(--purple-200)", borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 8, background: "#FBFAFF" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <strong style={{ flex: 1, fontSize: 15 }}>{m.accountName}</strong>
        <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
      </div>
      <span style={{ color: "var(--ink-muted)", fontSize: 13 }}>{[m.phoneMasked, m.accountNoMasked, m.nameMasked].join(" · ")} · Masked until verified</span>
      {m.relation === "in_this_chat" ? (
        <>
          <span style={{ fontSize: 13 }}>{m.inquiryNumber ? `This account is already Inquiry ${m.inquiryNumber} in this chat.` : "This account is already in this chat."}</span>
          {m.inquiryNumber && <button type="button" onClick={() => onOpen(m.inquiryNumber!)} style={{ ...chip(true, true), justifyContent: "center", minHeight: 38, fontWeight: 700 }}>{`Go to Inquiry ${m.inquiryNumber}`}</button>}
        </>
      ) : (
        <>
          {m.relation === "third_party" && <span style={{ fontSize: 13, color: "var(--status-watch-ink)", fontWeight: 600 }}>Different owner: the account holder must authorise before anything is shared.</span>}
          <span id={`topics-${m.ref}`} style={{ fontSize: 12.5, fontWeight: 700 }}>What Is It About?</span>
          <div role="radiogroup" aria-labelledby={`topics-${m.ref}`} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {topics.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={topic === t} onClick={() => onTopic(t)} style={chip(topic === t, false)}>{t}</button>
            ))}
          </div>
          {topic && topic === m.suggestedTopic && (
            <span style={{ fontSize: 12, color: "var(--ink-muted)", display: "inline-flex", alignItems: "center", gap: 5 }}><Sparkle size={12} />{`Airis picked ${topic} from the message`}</span>
          )}
          {error && <span role="alert" style={{ fontSize: 13, fontWeight: 600, color: "var(--status-watch-ink)" }}>{error}</span>}
          <button type="button" disabled={!topic || adding} onClick={onAdd}
            style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, padding: "0 16px", borderRadius: 999, border: 0, background: !topic || adding ? "var(--purple-200)" : "var(--purple)", color: "#fff", fontWeight: 700, fontSize: 14.5, fontFamily: "inherit", marginTop: 2 }}>
            {`Add as Inquiry ${nextNumber}`}
          </button>
        </>
      )}
    </section>
  );
}

/**
 * Find an Account: a panel over the Airis column. It sends the typed text to the API and shows what comes back;
 * the API detects the type, finds exact matches, suggests the topic and adds the inquiry.
 */
export function FindAccountPanel({ chatId, nextNumber, initialQuery, initialMessageId, onClose, onAdd, onOpenInquiry }: {
  chatId: string; nextNumber: number; initialQuery: string; initialMessageId: string | null;
  onClose: () => void; onAdd: (body: { ref: string; topic: string; messageId?: string }) => Promise<string | null>; onOpenInquiry: (n: number) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [type, setType] = useState<SearchTypeT>("any");
  const [messageId, setMessageId] = useState<string | null>(initialMessageId);
  const [result, setResult] = useState<AccountSearchResponseT | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [topics, setTopics] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(document.activeElement);
  const run = useRef(0);

  const search = async (q: string, t: SearchTypeT, msg: string | null) => {
    const text = q.trim();
    if (text.length < 3) { setSearchError("Type at least 3 characters."); setResult(null); return; }
    const n = ++run.current;
    setSearching(true); setSearchError(null); setAddError(null);
    const r = await searchAccounts(chatId, { query: text, type: t, ...(msg ? { messageId: msg } : {}) });
    if (n !== run.current) return;
    setSearching(false);
    if (r.ok) setResult(r.data);
    else { setResult(null); setSearchError(r.unavailable ? "Not available yet" : r.error); }
  };

  useEffect(() => {
    box.current?.focus();
    if (initialQuery.trim()) void search(initialQuery, "any", initialMessageId);
    const back = opener.current;
    return () => { if (back instanceof HTMLElement && back.isConnected) back.focus(); };
    // Runs once per open; the parent remounts the panel for each Look Up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Escape closes from anywhere, also after a disabled Search button dropped the focus.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);
  const shownType = result ? highlightedType(result.type, result.detectedType) : type;
  const caption = result ? detectedCaption(result.type, result.detectedType) : null;
  const pickType = (t: SearchTypeT) => { setType(t); if (query.trim().length >= 3) void search(query, t, messageId); };
  const topicOf = (m: AccountMatchT) => topics[m.ref] ?? m.suggestedTopic;
  const add = async (m: AccountMatchT) => {
    const topic = topicOf(m);
    if (!topic) return;
    setAdding(true); setAddError(null);
    const err = await onAdd({ ref: m.ref, topic, ...(messageId ? { messageId } : {}) });
    setAdding(false);
    if (err) setAddError(err);
  };

  return (
    <div role="dialog" aria-label="Find an Account" aria-modal="false"
      style={{ position: "absolute", inset: 0, zIndex: 30, background: "#fff", boxShadow: "-8px 0 24px rgba(28,23,72,0.16)", borderLeft: "1px solid var(--line)", display: "flex", flexDirection: "column", fontSize: 14, color: "var(--ink)" }}>
      <div style={{ flex: "none", padding: "16px 18px 10px", display: "flex", alignItems: "flex-start", gap: 10, borderBottom: "1px solid var(--line)" }}>
        <div style={{ flex: 1 }}>
          <h2 style={{ margin: 0, fontSize: 18, lineHeight: "24px", color: "var(--purple)" }}>Find an Account</h2>
          <span style={{ fontSize: 13, color: "var(--ink-muted)" }}>Add it to this chat as a new inquiry</span>
        </div>
        <button type="button" aria-label="Close Find an Account" onClick={onClose} style={{ width: 40, height: 40, border: 0, background: "transparent", color: "var(--ink-muted)", borderRadius: "50%" }}><X /></button>
      </div>
      <div style={{ flex: "1 1 0", minHeight: 0, overflowY: "auto", padding: "14px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
        <form role="search" onSubmit={(e) => { e.preventDefault(); void search(query, type, messageId); }} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8, border: "2px solid var(--purple)", borderRadius: 10, padding: "4px 6px 4px 12px", background: "#fff" }}>
            <Search />
            <input ref={box} aria-label="Account to Find" value={query} placeholder="Phone, account no., NRIC, passport, email or ticket" autoComplete="off"
              onChange={(e) => { setQuery(e.target.value); setMessageId(null); }}
              style={{ flex: 1, minWidth: 0, border: 0, outline: 0, fontSize: 15, fontFamily: "inherit", color: "var(--ink)", background: "transparent", minHeight: 36 }} />
            <button type="submit" disabled={searching} style={{ minHeight: 36, padding: "0 16px", borderRadius: 999, border: 0, background: "var(--purple)", color: "#fff", fontWeight: 700, fontSize: 14, fontFamily: "inherit" }}>{searching ? "Searching" : "Search"}</button>
          </span>
        </form>
        <div role="radiogroup" aria-label="Search By" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {SEARCH_TYPES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={shownType === t.id} onClick={() => pickType(t.id)} style={chip(shownType === t.id, true)}>
              {shownType === t.id && t.id !== "any" && <Check size={12} />}{t.label}
            </button>
          ))}
        </div>
        {caption && <span style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>{caption}</span>}
        {searchError && <span role="alert" style={{ fontSize: 13, fontWeight: 600, color: "var(--status-watch-ink)" }}>{searchError}</span>}
        <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {result && (
            <>
              <h3 style={{ margin: "4px 0 0", fontSize: 13, fontWeight: 700 }}>{matchHeading(result.matches.length)}</h3>
              {result.matches.length === 0 && result.detectedType !== "unknown" && <span style={{ fontSize: 13, color: "var(--ink-muted)" }}>{noMatchText(result.detectedType)}</span>}
              {result.matches.length === 0 && result.detectedType === "unknown" && <span style={{ fontSize: 13, color: "var(--ink-muted)" }}>{noMatchText("unknown")}</span>}
              {result.matches.map((m) => (
                <MatchCard key={m.ref} m={m} topics={result.topics} nextNumber={nextNumber} topic={topicOf(m) ?? null} onTopic={(t) => setTopics((s) => ({ ...s, [m.ref]: t }))}
                  onAdd={() => void add(m)} onOpen={(n) => { onOpenInquiry(n); onClose(); }} adding={adding} error={addError} />
              ))}
            </>
          )}
        </div>
      </div>
      <div style={{ flex: "none", padding: "10px 18px", borderTop: "1px solid var(--line)", fontSize: 12, color: "var(--ink-muted)", display: "flex", gap: 8, alignItems: "flex-start" }}>
        <Lock /><span>Exact matches only. Details stay masked until the customer passes the checks for that account. Every search is audited.</span>
      </div>
    </div>
  );
}
