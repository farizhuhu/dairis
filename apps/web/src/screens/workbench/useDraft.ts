import { useCallback, useEffect, useRef, useState } from "react";
import type { AirisPanel, DraftAdvisories } from "@dairis/contracts";
import { adviseDraft, checkDraft } from "../../api/client";
import { blockView, canSend, edit, initialDraft, receive, sendBlockedBy, startRewriteCheck, useRewriteFlag, type Block, type DraftState } from "./draft";

/**
 * Binds the pure draft state machine in draft.ts to the composer and POST /v1/chats/:id/messages/check.
 * State lives in a ref as well as React state so a late result is compared with the draft as it is now.
 */
export function useDraft(chatId: string, panel: AirisPanel | null, busy: boolean, consolidationOn = false) {
  const [draft, setDraft] = useState<DraftState>(() => initialDraft(chatId, ""));
  const ref = useRef(draft);
  const apply = useCallback((next: DraftState) => { ref.current = next; setDraft(next); }, []);

  const block: Block | null = panel?.block ?? null;
  const blockKey = block ? `${block.original}\u0000${block.rewrite}` : "";
  // The composer opens with the API's draft for the next step. While a block is showing it keeps the blocked original: the rewrite waits in the preview.
  const prefill = block ? block.original : panel?.agentDraft ?? "";
  useEffect(() => { apply(initialDraft(chatId, prefill)); }, [chatId, panel?.step, blockKey, panel?.agentDraft, apply]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const clear = useCallback(() => apply(initialDraft(chatId, "")), [apply, chatId]);
  /** Edit on a held reply, or Add Questions: put text in the composer. */
  const fill = useCallback((t: string) => apply(initialDraft(chatId, t)), [apply, chatId]);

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
    sendBlockedBy: sendBlockedBy(draft, ctx),
    canSend: canSend(draft, ctx),
    useRewrite: useRewriteFlag(draft, block),
    view: blockView(draft, block),
  };
}
