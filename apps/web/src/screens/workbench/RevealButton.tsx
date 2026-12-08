import type { FieldName } from "../../api/types";
import type { Revealed } from "./useWorkbench";

/** A masked value that reveals through POST /v1/chats/{id}/reveal. Shows the API's value while the reveal is live. */
export function RevealButton({ chatId, field, masked, label, revealed, onReveal, size = 14, inquiry = 1 }: {
  chatId: string; field: FieldName; masked: string; label: string; revealed: Revealed | null; onReveal: (f: FieldName, inquiry?: number) => void; mono?: boolean; size?: number; inquiry?: number;
}) {
  const live = revealed && revealed.chatId === chatId && revealed.field === field && revealed.inquiry === inquiry ? revealed : null;
  return (
    <button type="button" aria-label={`Show ${label} for three seconds`} onClick={() => onReveal(field, inquiry)}
      style={{ border: 0, borderBottom: "1.5px dotted var(--ink-muted)", borderRadius: 4, padding: "1px 6px", fontSize: size, fontWeight: 600, color: "var(--ink)", fontFamily: "inherit", fontVariantNumeric: "tabular-nums", background: live ? "var(--purple-200)" : "transparent" }}>
      {live ? live.value : masked}
    </button>
  );
}
