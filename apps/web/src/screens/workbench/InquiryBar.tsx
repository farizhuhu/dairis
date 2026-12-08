import type { InquiryT } from "../../api/types";
import { Check } from "./icons";
import { chipStatus, shortAccount } from "./inquiryView";

const circle = (on: boolean) => ({ width: 20, height: 20, borderRadius: "50%", flex: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, background: on ? "var(--purple)" : "var(--purple-100)", color: on ? "#fff" : "var(--purple)" }) as const;

/** One slim line under the chat header: a chip per inquiry, then Add Inquiry. The API says which is selected and what each still needs. */
export function InquiryBar({ inquiries, active, canAdd, onSelect, onAdd }: { inquiries: InquiryT[]; active: number; canAdd: boolean; onSelect: (n: number) => void; onAdd: () => void }) {
  if (inquiries.length === 0) return null;
  return (
    <div role="group" aria-label="Inquiries" style={{ flex: "none", display: "flex", alignItems: "center", gap: 6, padding: "6px 12px", borderBottom: "1px solid var(--purple-200)", background: "var(--purple-100)", overflowX: "auto", whiteSpace: "nowrap" }}>
      <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--ink-muted)", marginRight: 2 }}>Inquiries</span>
      {inquiries.map((i) => {
        const on = i.number === active;
        const st = chipStatus(i);
        return (
          <button key={i.number} type="button" aria-pressed={on} aria-label={`Inquiry ${i.number}, ${i.topic}, ${shortAccount(i.accountName)}, ${st.kind === "verified" ? "Verified" : st.label}`} onClick={() => onSelect(i.number)}
            style={{ flex: "none", display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, padding: "4px 8px 4px 6px", borderRadius: 999, border: on ? "2px solid var(--purple)" : "1px solid var(--line)", background: "#fff", boxShadow: on ? "0 1px 4px rgba(93,63,211,0.25)" : "none", fontSize: 13.5, color: "var(--ink)", fontFamily: "inherit" }}>
            <span aria-hidden="true" style={circle(on)}>{i.number}</span>
            <strong aria-hidden="true">{i.topic}</strong>
            <span aria-hidden="true" style={{ color: "var(--ink-muted)", fontSize: 12.5 }}>{shortAccount(i.accountName)}</span>
            {st.kind === "verified" ? <span aria-hidden="true" style={{ color: "var(--status-ok-ink)", display: "inline-flex" }}><Check size={15} /></span> : <span aria-hidden="true" style={{ background: "var(--status-watch-bg)", color: "var(--status-watch-ink)", borderRadius: 999, padding: "0 8px", fontSize: 12, lineHeight: "20px", fontWeight: 600 }}>{st.label}</span>}
          </button>
        );
      })}
      <button type="button" disabled={!canAdd} onClick={onAdd}
        style={{ flex: "none", display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, padding: "0 14px", borderRadius: 999, border: "1.5px dashed var(--purple-200)", background: "#fff", color: "var(--purple)", fontWeight: 700, fontSize: 13.5, fontFamily: "inherit" }}>
        <span aria-hidden="true" style={{ fontSize: 17, lineHeight: 1 }}>+</span>Add Inquiry
      </button>
    </div>
  );
}
