import { useCallback, useEffect, useRef, useState } from "react";
import type { ArticulateOptions, ArticulateResponse } from "@dairis/contracts";
import { articulateDraft } from "../../api/client";

export type ArticulateDim = keyof ArticulateOptions;

/**
 * The Articulate panel (docs/articulate-button.md section 1). Holds only what the panel shows: whether it is open, the draft it was opened on
 * and the API's last answer. Every choice, label and rewrite comes from POST /v1/chats/:id/articulator/articulate.
 * Editing the reply box closes the panel: a rewrite belongs to the text it was made from.
 */
export function useArticulate(chatId: string, draftText: string) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState("");
  const [result, setResult] = useState<ArticulateResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const close = useCallback(() => { seq.current++; setOpen(false); setResult(null); setLoading(false); setError(null); }, []);
  useEffect(() => { close(); }, [chatId, close]);
  useEffect(() => { if (open && draftText !== source) close(); }, [open, draftText, source, close]);

  const run = useCallback(async (text: string, options?: ArticulateOptions) => {
    const n = ++seq.current;
    setLoading(true);
    setError(null);
    const r = await articulateDraft(chatId, { text, ...(options ?? {}) });
    if (n !== seq.current) return;
    setLoading(false);
    if (r.ok) setResult(r.data);
    else setError(r.error);
  }, [chatId]);

  /** The Articulate button: opens the panel on the current draft with Airis's first choices. */
  const start = useCallback(() => {
    if (!draftText.trim()) return;
    setOpen(true);
    setSource(draftText);
    setResult(null);
    void run(draftText);
  }, [draftText, run]);

  /** A chip: the same draft with one choice changed. */
  const pick = useCallback((dim: ArticulateDim, id: string) => {
    if (!result || result.options[dim] === id) return;
    void run(source, { ...result.options, [dim]: id } as ArticulateOptions);
  }, [result, run, source]);

  return { open, result, loading, error, start, pick, close };
}
