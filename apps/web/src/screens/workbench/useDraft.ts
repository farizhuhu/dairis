import { useCallback, useEffect, useRef, useState } from "react";
import type { AirisPanel, ArticulatedSend, ArticulatorCheck, ArticulatorStyle, DraftAdvisories } from "@dairis/contracts";
import { adviseDraft, checkDraft } from "../../api/client";
import { blockView, canSend, edit, initialDraft, receive, sendBlockedBy, startRewriteCheck, useRewriteFlag, type Block, type DraftState } from "./draft";

/**
 * Binds the pure draft state machine in draft.ts to the composer and POST /v1/chats/:id/messages/check.
 * State lives in a ref as well as React state so a late result is compared with the draft as it is now.
 */
export function useDraft(chatId: string, panel: AirisPanel | null, busy: boolean, consolidationOn = false, articulatorOn = false, onKeep?: (draftHash: string) => void) {
  const [draft, setDraft] = useState<DraftState>(() => initialDraft(chatId, ""));
  const ref = useRef(draft);
  const apply = useCallback((next: DraftState) => { ref.current = next; setDraft(next); }, []);

  /** Which suggested version the agent put in the reply box; the next send carries it. The API decides whether the tag applies. */
  const [mark, setMark] = useState<ArticulatedSend | null>(null);

  const block: Block | null = panel?.block ?? null;
  const blockKey = block ? `${block.original}\u0000${block.rewrite}` : "";
  // The composer opens with the API's draft for the next step. While a block is showing it keeps the blocked original: the rewrite waits in the preview.
  const prefill = block ? block.original : panel?.agentDraft ?? "";
  useEffect(() => { setMark(null); apply(initialDraft(chatId, prefill)); }, [chatId, panel?.step, blockKey, panel?.agentDraft, apply]); // eslint-disable-line react-hooks/exhaustive-deps

  const setText = useCallback((text: string) => apply(edit(ref.current, text)), [apply]);

  /** Use Rewrite: puts the rewrite in the composer and asks the API to check it. Never sends. */
  const applyRewrite = useCallback(async (rewrite: string) => {
    const { state, request } = startRewriteCheck(ref.current, rewrite);
    if (!request) return;
    apply(state);
    const r = await checkDraft(request.chatId, request.text);
    const outcome = r.ok ? { result: r.data.check.result, reason: r.data.check.reason, rewrite: r.data.check.rewrite } : { result: "error" as const };
    apply(receive(ref.current, request, outcome));
  }, [apply]);

  /** Reply consolidation: rule-based advice from the advise route, never a model call (FR5 questions, FR6 exception). Asked after a short pause in typing; only while the queue has consolidation on. */
  const [adv, setAdv] = useState<{ chatId: string; text: string; advisories: DraftAdvisories } | null>(null);
  const text = draft.text;
  useEffect(() => {
    if (!consolidationOn || !text.trim() || busy) return;
    let live = true;
    const t = setTimeout(() => {
      void adviseDraft(chatId, text).then((r) => { if (live && r.ok) setAdv({ chatId, text, advisories: r.data.advisories }); });
    }, 700);
    return () => { live = false; clearTimeout(t); };
  }, [chatId, text, consolidationOn, busy]);
  const advisories = adv && adv.chatId === chatId && adv.text === text ? adv.advisories : null;

  /** The send went out or is held: the composer empties. */
  const clear = useCallback(() => { setMark(null); apply(initialDraft(chatId, "")); }, [apply, chatId]);
  /** Edit on a held reply, Add Questions, a presenter draft or a version: put text in the composer. */
  const fill = useCallback((t: string, style?: ArticulatedSend["style"]) => { setMark(style ? { style } : null); apply(initialDraft(chatId, t)); }, [apply, chatId]);

  /** Articulator AI: the draft check, asked after a short pause in typing. Its answer drives the strip. */
  const [art, setArt] = useState<{ chatId: string; text: string; result: ArticulatorCheck | null } | null>(null);
  const [kept, setKept] = useState<string[]>([]);
  const [chip, setChip] = useState<{ hash: string; style: ArticulatorStyle } | null>(null);
  useEffect(() => {
    if (!articulatorOn || !text.trim() || busy) return;
    let live = true;
    const t = setTimeout(() => {
      void checkDraft(chatId, text).then((r) => { if (live && r.ok) setArt({ chatId, text, result: r.data.articulator }); });
    }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [chatId, text, articulatorOn, busy]);
  useEffect(() => { setKept([]); setChip(null); }, [chatId]);
  const current = articulatorOn && art && art.chatId === chatId && art.text === text ? art.result : null;
  const hidden = !!current && kept.includes(current.draftHash);
  const shown = current && !hidden ? current : null;
  const selected: ArticulatorStyle | null = shown && shown.fit !== "easy"
    ? (chip && chip.hash === shown.draftHash && shown.versions.some((v) => v.style === chip.style) ? chip.style : shown.recommended ?? shown.versions[0]?.style ?? null)
    : null;
  const selectChip = (style: ArticulatorStyle) => { if (shown) setChip({ hash: shown.draftHash, style }); };
  const useVersion = (style: ArticulatorStyle, versionText: string) => fill(versionText, style);
  const keepMine = () => { if (!current) return; setKept((k) => [...k, current.draftHash]); onKeep?.(current.draftHash); };

  const ctx = { block, busy };
  return {
    draft,
    block,
    text: draft.text,
    setText,
    applyRewrite,
    advisories,
    clear,
    fill,
    articulator: shown,
    articulatorSelected: selected,
    selectChip,
    useVersion,
    keepMine,
    articulated: mark,
    sendBlockedBy: sendBlockedBy(draft, ctx),
    canSend: canSend(draft, ctx),
    useRewrite: useRewriteFlag(draft, block),
    view: blockView(draft, block),
  };
}
