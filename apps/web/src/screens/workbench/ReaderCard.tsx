import type { ReaderProfile } from "@dairis/contracts";
import { StatusPill } from "../../ui";
import { clock } from "./Inbox";
import { Sparkle } from "./icons";
import { TONE_STYLE } from "./tone";

/** "How Mei Ling Reads": what Airis has learned about how this customer reads. Every line comes from the API. */
export function ReaderCard({ reader: r }: { reader: ReaderProfile }) {
  const title = `How ${r.name} Reads`;
  const row = (k: string, v: React.ReactNode) => (
    <div style={{ display: "flex", gap: 12, alignItems: "baseline" }}>
      <dt style={{ flex: "0 0 74px", color: "var(--ink-muted)" }}>{k}</dt>
      <dd style={{ margin: 0, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>{v}</dd>
    </div>
  );
  const w = TONE_STYLE.watch;
  return (
    <section aria-label={title} style={{ margin: "0 14px", background: "#fff", border: "1.5px solid var(--purple-200)", borderRadius: 14, padding: "10px 16px", fontSize: 14.5, color: "var(--ink)" }}>
      <h2 style={{ margin: 0, fontSize: 16, lineHeight: "24px", fontWeight: 700, display: "flex", alignItems: "center", gap: 8, color: "var(--ink)" }}>
        <span style={{ color: "var(--purple)", display: "inline-flex" }}><Sparkle size={16} /></span>
        <span>{title}</span>
        <span style={{ marginLeft: "auto", fontSize: 13, fontWeight: 600, color: "var(--ink-muted)", whiteSpace: "nowrap" }}>{`From ${r.fromMessages} ${r.fromMessages === 1 ? "message" : "messages"}`}</span>
      </h2>
      <dl style={{ margin: "8px 0 0", display: "flex", flexDirection: "column", gap: 4 }}>
        {row("Words", <><span>{`${r.words.label} · ${r.words.advice}`}</span>{r.words.lowered && <StatusPill tone="watch">{`Lowered ${clock(r.words.lowered.at)}`}</StatusPill>}</>)}
        {row("Length", `${r.length.label} · ${r.length.advice}`)}
        {r.mood && row("Mood", `${r.mood.label} · ${r.mood.advice}`)}
        {row("Language", r.language)}
      </dl>
      {r.words.lowered && (
        <p style={{ margin: "8px 0 0", background: w.bg, border: `1px solid ${w.line}`, color: "var(--ink)", borderRadius: 10, padding: "6px 10px", fontSize: 13.5 }}>{r.words.lowered.note}</p>
      )}
      {r.understood.of > 0 && (
        <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--line)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <strong>Replies Understood</strong>
          <StatusPill tone={r.understood.yes === r.understood.of ? "ok" : "watch"}>{`${r.understood.yes} of ${r.understood.of}`}</StatusPill>
        </div>
      )}
    </section>
  );
}
