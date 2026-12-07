import type { AirisPanel } from "@dairis/contracts";
import type { CloseReason } from "../../api/types";

export interface SendPayload { text: string; useRewrite?: true }

/** What the main action button sends. Text comes from the API panel; nothing is worked out here. Null means nothing to send. */
export function sendPayloadFor(label: string | null, panel: Pick<AirisPanel, "agentDraft" | "suggestedReply">, composerText: string): SendPayload | null {
  const pick = (t: string | null | undefined) => (t && t.trim() ? t : null);
  if (label === "Use Rewrite") { const t = pick(panel.agentDraft); return t ? { text: t, useRewrite: true } : null; }
  if (label === "Use Suggested Reply") { const t = pick(panel.suggestedReply); return t ? { text: t } : null; }
  const t = pick(composerText);
  return t ? { text: composerText } : null;
}

/** The close reason the picker opens with: the API's suggestion, or nothing. */
export const initialCloseReason = (panel: { suggestedCloseReason?: CloseReason | null } | null | undefined): CloseReason | null => panel?.suggestedCloseReason ?? null;
