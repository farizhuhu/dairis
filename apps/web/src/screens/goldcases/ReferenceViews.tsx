import { getAssistGoldCase, getKnowledgeArticle } from "../../api/client";
import { Block, Notice, SourceChip } from "./parts";
import { dateLabel } from "./goldView";
import { useLoad } from "./useLoad";

/** An approved knowledge article, opened inside the Airis column. */
export function ArticleView({ id, backLabel, onBack }: { id: string; backLabel: string; onBack: () => void }) {
  const a = useLoad(() => getKnowledgeArticle(id), id);
  const back = <button type="button" className="ab-link" onClick={onBack}>← {backLabel}</button>;
  return (
    <section aria-label="Knowledge Article" className="ab-card">
      <div className="ab-body">
        {back}
        {a.state === "loading" && !a.data && <Block kind="loading" title="Loading the Article" />}
        {!a.data && a.state === "error" && <Block kind="error" title="Could Not Load the Article" text={a.error} onRetry={a.reload} />}
        {a.data && (
          <>
            <h2 style={{ margin: 0, fontSize: 22, lineHeight: "28px", color: "var(--ink)" }}>{a.data.title}</h2>
            {a.data.caption && <span className="caption" data-testid="article-caption">{a.data.caption}</span>}
            <span className="caption">{a.data.id} · Version {a.data.version} · {a.data.owner} · Approved {dateLabel(a.data.approvedAt)}</span>
            <p style={{ margin: 0 }}>{a.data.summary}</p>
            <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>{a.data.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
          </>
        )}
      </div>
    </section>
  );
}

/** An approved Gold Case, redacted by the API, opened inside the Airis column. An authored example reads as a worked example. */
export function GoldCaseView({ chatId, id, backLabel, onBack, onArticle }: { chatId: string; id: string; backLabel: string; onBack: () => void; onArticle: (id: string) => void }) {
  const g = useLoad(() => getAssistGoldCase(chatId, id), `${chatId}|${id}`);
  const back = <button type="button" className="ab-link" onClick={onBack}>← {backLabel}</button>;
  const d = g.data;
  const authored = d?.sourceType === "authored_example";
  return (
    <section aria-label="Gold Case" className="ab-card" data-goldcase={id}>
      <div className="ab-body">
        {back}
        {g.state === "loading" && !d && <Block kind="loading" title="Loading the Gold Case" />}
        {!d && g.state === "error" && <Block kind="error" title="This Gold Case Is Not Available" text={g.error} onRetry={g.reload} />}
        {d && (
          <>
            <h2 style={{ margin: 0, fontSize: 22, lineHeight: "28px", color: "var(--ink)" }}>{d.goldCaseId} · {d.title}</h2>
            <span style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><SourceChip type={d.sourceType} label={d.sourceLabel} /></span>
            <span className="caption">{d.categoryLabel} › {d.scenarioLabel} · Approved by {d.approvedBy} · {dateLabel(d.approvedAt)}</span>
            <Notice tone="info"><strong>{d.policyNote}</strong>{d.article && <> <button type="button" className="ab-link" style={{ display: "inline" }} onClick={() => onArticle(d.article!.id)}>Open Article</button></>}</Notice>
            {authored && <Notice tone="watch">This is a worked example written by a person to show good handling. It is not a real outcome.</Notice>}
            <div><strong>When it applies</strong><div>{d.appliesWhen}</div></div>
            <div><strong>{authored ? "Suggested handling" : "How it was handled"}</strong><div style={{ whiteSpace: "pre-line" }}>{d.recommendedHandling}</div></div>
            {d.exampleContent && <div><strong>{authored ? "Worked example" : "Example"}</strong><div style={{ whiteSpace: "pre-line", background: "var(--grey-100)", borderRadius: 8, padding: "8px 10px" }}>{d.exampleContent}</div></div>}
            {d.highlightedTurns.length > 0 && (
              <div><strong>Highlighted turns</strong>{d.highlightedTurns.map((t) => <div key={t.id} className="caption" style={{ fontSize: 14 }}>{t.who}: {t.text}</div>)}</div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
