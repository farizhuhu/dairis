import { useCallback, useEffect, useRef, useState } from "react";
import type { AirisPanel, Event, Journey } from "@dairis/contracts";
import { chatAction, closeChat, getAirisPanel, getChat, getJourney, listChats, revealField, sendMessage, setAgentStatus } from "../../api/client";
import type { ChatDetailT, ChatSummaryT, CloseReason, FieldName } from "../../api/types";

export type Loadable<T> = { state: "idle" | "loading" | "ready" | "unavailable" | "error"; data: T | null; error?: string };
const idle = <T,>(): Loadable<T> => ({ state: "idle", data: null });

export type Revealed = { chatId: string; field: FieldName; value: string; until: number };

/** All Workbench data and actions. It renders what the API returns and refetches on events; it decides nothing. */
export function useWorkbench(agentId: string) {
  const [chats, setChats] = useState<ChatSummaryT[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Loadable<ChatDetailT>>(idle());
  const [panel, setPanel] = useState<Loadable<AirisPanel>>(idle());
  const [journey, setJourney] = useState<Loadable<Journey>>(idle());
  const [agent, setAgent] = useState<{ status: "available" | "offline"; since: number; maxSlots: number }>(() => {
    let status: "available" | "offline" = "offline";
    let since = Date.now();
    try {
      const raw = sessionStorage.getItem("airis.agent");
      if (raw) { const o = JSON.parse(raw); status = o.status === "available" ? "available" : "offline"; since = Number(o.since) || since; }
    } catch { /* ignore */ }
    return { status, since, maxSlots: 3 };
  });
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const [revealNote, setRevealNote] = useState<string | null>(null);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = useRef<string | null>(null);
  selected.current = selectedId;
  const seq = useRef({ detail: 0, panel: 0, journey: 0 });

  const persistAgent = (status: "available" | "offline", since: number) => {
    try { sessionStorage.setItem("airis.agent", JSON.stringify({ status, since })); } catch { /* ignore */ }
  };

  const loadChats = useCallback(async () => {
    // All chats, not only this agent's: queued chats have no agent yet and wait in Kept Warm By AI.
    const r = await listChats();
    if (r.ok) setChats(r.data.chats);
    else setChats((c) => c ?? []);
  }, []);

  const loadPanel = useCallback(async (id: string) => {
    const n = ++seq.current.panel;
    const r = await getAirisPanel(id);
    if (n !== seq.current.panel || selected.current !== id) return;
    if (r.ok) setPanel({ state: "ready", data: r.data });
    else setPanel((p) => (r.unavailable ? { state: "unavailable", data: null } : { state: "error", data: p.data, error: r.error }));
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const n = ++seq.current.detail;
    const r = await getChat(id);
    if (n !== seq.current.detail || selected.current !== id) return;
    if (r.ok) setDetail({ state: "ready", data: r.data });
    else setDetail((d) => ({ state: "error", data: d.data?.id === id ? d.data : null, error: r.error }));
  }, []);

  const loadJourney = useCallback(async (customerId: string, chatId: string) => {
    const n = ++seq.current.journey;
    const r = await getJourney(customerId);
    if (n !== seq.current.journey || selected.current !== chatId) return;
    if (r.ok) setJourney({ state: "ready", data: r.data });
    else setJourney((j) => (r.unavailable ? { state: "unavailable", data: null } : { state: "error", data: j.data, error: r.error }));
  }, []);

  useEffect(() => { void loadChats(); }, [loadChats]);

  // Keep a valid selection: first chat in the list when nothing is chosen.
  useEffect(() => {
    if (!chats) return;
    if (selectedId && chats.some((c) => c.id === selectedId)) return;
    setSelectedId(chats[0]?.id ?? null);
  }, [chats, selectedId]);

  const customerId = chats?.find((c) => c.id === selectedId)?.customerId ?? null;
  useEffect(() => {
    setRevealed(null); setRevealNote(null); setActionNote(null);
    if (!selectedId) { setDetail(idle()); setPanel(idle()); setJourney(idle()); return; }
    setDetail((d) => (d.data?.id === selectedId ? d : { state: "loading", data: null }));
    setPanel({ state: "loading", data: null });
    setJourney({ state: "loading", data: null });
    void loadDetail(selectedId);
    void loadPanel(selectedId);
  }, [selectedId, loadDetail, loadPanel]);
  useEffect(() => { if (selectedId && customerId) void loadJourney(customerId, selectedId); }, [selectedId, customerId, loadJourney]);

  const refreshSelected = useCallback(() => {
    const id = selected.current;
    if (!id) return;
    void loadDetail(id);
    void loadPanel(id);
  }, [loadDetail, loadPanel]);

  const timer = useRef<ReturnType<typeof setTimeout>>();
  const onEvent = useCallback((e: Event) => {
    if (e.type === "agent.status_changed" && e.agentId === agentId) {
      setAgent((a) => { const since = Date.parse(e.at) || Date.now(); persistAgent(e.status, since); return { ...a, status: e.status, since }; });
    }
    const chatId = "chatId" in e ? e.chatId : null;
    const inboxEvent = e.type.startsWith("chat.") || e.type === "agent.status_changed" || e.type === "message.received" || e.type.startsWith("airis.");
    if (inboxEvent) {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void loadChats(), 120);
    }
    if (chatId && chatId === selected.current) {
      refreshSelected();
      if (e.type === "airis.updated" || e.type === "chat.closed") { const cid = detailCustomer.current; if (cid) void loadJourney(cid, chatId); }
    }
  }, [agentId, loadChats, refreshSelected, loadJourney]);
  const detailCustomer = useRef<string | null>(null);
  detailCustomer.current = customerId;

  // Re-mask after the TTL.
  useEffect(() => {
    if (!revealed) return;
    const ms = Math.max(0, revealed.until - Date.now());
    const t = setTimeout(() => setRevealed(null), ms);
    return () => clearTimeout(t);
  }, [revealed]);

  const refreshAll = useCallback(() => { void loadChats(); refreshSelected(); }, [loadChats, refreshSelected]);

  const toggleStatus = async () => {
    const next = agent.status === "available" ? "offline" : "available";
    setBusy(true);
    const r = await setAgentStatus(agentId, next);
    setBusy(false);
    if (r.ok) {
      const since = Date.parse(r.data.statusSince) || Date.now();
      setAgent({ status: r.data.status, since, maxSlots: r.data.maxSlots });
      persistAgent(r.data.status, since);
      void loadChats();
    } else setActionNote(r.error);
  };

  const note = (r: { ok: boolean; error?: string; unavailable?: boolean }) => {
    setActionNote(r.ok ? null : r.unavailable ? "Not available yet" : r.error ?? "That did not work.");
  };

  const send = async (text: string, useRewrite = false) => {
    const id = selected.current;
    if (!id || !text.trim()) return;
    setBusy(true);
    const r = await sendMessage(id, useRewrite ? { text, useRewrite: true } : { text });
    setBusy(false);
    note(r);
    refreshSelected();
    void loadChats();
  };

  const act = async (type: "verify_identity" | "pulse_check") => {
    const id = selected.current;
    if (!id) return;
    setBusy(true);
    const r = await chatAction(id, type);
    setBusy(false);
    note(r);
    if (r.ok) setPanel({ state: "ready", data: r.data.panel });
    refreshSelected();
  };

  const close = async (reason: CloseReason) => {
    const id = selected.current;
    if (!id) return;
    setBusy(true);
    const r = await closeChat(id, reason);
    setBusy(false);
    note(r);
    refreshSelected();
    void loadChats();
  };

  const reveal = async (field: FieldName) => {
    const id = selected.current;
    if (!id) return;
    setRevealNote(null);
    const r = await revealField(id, field);
    if (r.ok) setRevealed({ chatId: id, field, value: r.data.value, until: Date.now() + r.data.ttlSeconds * 1000 });
    else {
      setRevealed(null);
      setRevealNote(r.status === 403 ? "Verify identity first" : r.unavailable ? "Not available yet" : r.error);
    }
  };

  return { chats, selectedId, select: setSelectedId, detail, panel, journey, agent, revealed, revealNote, actionNote, busy, onEvent, refreshAll, toggleStatus, send, act, close, reveal };
}
