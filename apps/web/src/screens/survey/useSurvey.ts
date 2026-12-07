import { useCallback, useEffect, useRef, useState } from "react";
import type { ApproveRecommendationResponse, Event, MailboxReadResponse, SurveyInsightsView } from "@dairis/contracts";
import { approveRecommendation, getSurvey, listSurveys, readMailbox } from "../../api/client";
import { idle, settle, type Loadable } from "../shared/load";

/** Events that change what the Survey screen shows. */
export const refreshesSurvey = (type: string) => type.startsWith("survey.") || type === "insight.created" || type.startsWith("evaluation.");

/** All Survey screen data and actions. It renders what the API returns, refetches on events and decides nothing. */
export function useSurvey() {
  const [view, setView] = useState<Loadable<SurveyInsightsView>>({ state: "loading", data: null });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [read, setRead] = useState<MailboxReadResponse | null>(null);
  const [reading, setReading] = useState(false);
  const [approving, setApproving] = useState(false);
  const [approved, setApproved] = useState<ApproveRecommendationResponse | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const picked = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const load = useCallback(async () => {
    const r = await listSurveys();
    setView((v) => settle(r, v.state === "loading" ? idle() : v));
    if (r.ok && !picked.current) {
      // First look: the item that needs a decision, else the first row.
      const first = r.data.items.find((i) => i.evaluation?.approval.blocked) ?? r.data.items[0];
      if (first) { setSelectedId(first.id); picked.current = true; }
    }
  }, []);
  useEffect(() => { void load(); return () => clearTimeout(timer.current); }, [load]);

  const select = useCallback(async (id: string) => {
    picked.current = true;
    setSelectedId(id);
    setApproved(null);
    setNote(null);
    const r = await getSurvey(id); // the API bar shows GET /v1/surveys/{id}
    if (r.ok) setView((v) => (v.data ? { ...v, data: { ...v.data, items: v.data.items.map((i) => (i.id === id ? r.data : i)) } } : v));
  }, []);

  const doRead = useCallback(async () => {
    setReading(true);
    setNote(null);
    const r = await readMailbox(true);
    if (r.ok) {
      setRead(r.data);
      await load();
      const first = r.data.replies[0]?.surveyId;
      if (first) { picked.current = true; setSelectedId(first); setApproved(null); }
    } else setNote(r.unavailable ? "Reading the mailbox is not available yet." : r.error);
    setReading(false);
  }, [load]);

  const approve = useCallback(async (evaluationId: string) => {
    setApproving(true);
    setNote(null);
    const r = await approveRecommendation(evaluationId);
    if (r.ok) setApproved(r.data);
    else setNote(r.unavailable ? "Approval is not available yet." : r.error);
    await load();
    setApproving(false);
  }, [load]);

  const onEvent = useCallback((e: Event) => {
    if (!refreshesSurvey(e.type)) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { void load(); }, 150);
  }, [load]);

  return { view, selectedId, read, reading, approving, approved, note, select, doRead, approve, onEvent, reload: load };
}
