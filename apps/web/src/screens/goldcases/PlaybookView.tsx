import { useState } from "react";
import type { AirisPanel, ChecklistItemState } from "@dairis/contracts";
import { confirmPlaybookItem, getPlaybookRun } from "../../api/client";
import { Block, Notice, SourceChip } from "./parts";
import { ExternalIcon, InfoIcon, TickFilled } from "./assistIcons";
import { StatusPill } from "../../ui";
import { FIXED } from "./goldView";
import { useLoad } from "./useLoad";

function Step({ it, busy, onConfirm, onArticle }: { it: ChecklistItemState; busy: boolean; onConfirm: (id: string, branch?: number) => void; onArticle: (id: string) => void }) {
  const cur = it.status === "next" || it.status === "confirm";
  const done = it.status === "done";
  return (
    <li className="pb-step" data-item={it.id} data-status={it.status === "confirm" ? "next" : it.status} data-checksource={it.checkSource} style={{ listStyle: "none" }}>
      <div className="pb-top">
        {done ? <TickFilled /> : <span className={`pb-num ${cur ? "pb-num-cur" : "pb-num-pend"}`} aria-hidden="true">{it.number}</span>}
        <strong>{it.number}. {it.text}</strong>
        <span className={`pb-pill ${done ? "pb-pill-done" : cur ? "pb-pill-cur" : "pb-pill-pend"}`}>{done ? "Completed" : cur ? "Current Step" : "Pending"}</span>
      </div>
      {done && (it.evidence || it.chosenBranch !== null) && (
        <span className="caption" style={{ paddingLeft: 32 }}>
          {it.chosenBranch !== null && it.branches[it.chosenBranch] ? `Path: ${it.branches[it.chosenBranch].when}` : it.evidence}
          {it.doneBy === "agent" ? " · Confirmed by you" : it.doneBy === "system" ? " · From system data" : ""}
        </span>
      )}
      {cur && (
        <div style={{ paddingLeft: 32, display: "flex", flexDirection: "column", gap: 8 }}>
          {it.detail && <span>{it.detail}</span>}
          {it.article && <button type="button" className="ab-link" onClick={() => onArticle(it.article!.id)} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Open Article <ExternalIcon color="var(--purple)" /></button>}
          {it.suggestion && <span style={{ fontWeight: 600 }}>{it.suggestion}</span>}
          {it.kind === "decision" && (
            <>
              {!it.suggestion && <span className="caption">Daisy cannot tell which path applies. Choose the one that fits this chat.</span>}
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {it.branches.map((b, i) => (
                  <button key={i} type="button" className="pb-branch" disabled={busy} onClick={() => onConfirm(it.id, i)}>
                    <strong>{b.when}</strong><span>{b.then}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {it.kind !== "decision" && it.needsAgentConfirmation && (
            <div><button type="button" className="ab-pill ab-pill-solid" disabled={busy} onClick={() => onConfirm(it.id)}>Confirm</button></div>
          )}
          {it.kind !== "decision" && !it.needsAgentConfirmation && <span className="caption">Daisy ticks this itself from system records.</span>}
          {it.stpCandidate && <span><StatusPill tone="info">{FIXED.stp}</StatusPill></span>}
        </div>
      )}
    </li>
  );
}

/** The opened playbook inside the Airis column (mockup 1). The checklist, step states and references all come from PlaybookRun. */
export function PlaybookView({ chatId, playbookId, tick, onBack, onArticle, onGold, onPanel }: {
  chatId: string; playbookId: string; tick: number; onBack: () => void; onArticle: (id: string) => void; onGold: (id: string) => void; onPanel: (p: AirisPanel) => void;
}) {
  const run = useLoad(() => getPlaybookRun(chatId, playbookId), `${chatId}|${playbookId}`, tick);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const back = <button type="button" className="ab-link" onClick={onBack}>← Back to Agent Brief</button>;

  if (run.state === "loading" && !run.data) return <div className="ab-card"><div className="ab-body">{back}<Block kind="loading" title="Loading the Playbook" /></div></div>;
  if (!run.data) return <div className="ab-card"><div className="ab-body">{back}<Block kind="error" title={run.unavailable ? "This Playbook Is Not Available" : "Could Not Load the Playbook"} text={run.unavailable ? "It may have been withdrawn or suspended. Go back to the Agent Brief." : run.error} onRetry={run.reload} /></div></div>;
  const r = run.data;

  const confirm = async (itemId: string, branch?: number) => {
    setBusy(true); setError(null);
    const res = await confirmPlaybookItem(chatId, branch === undefined ? { playbookId, itemId } : { playbookId, itemId, branch });
    setBusy(false);
    if (res.ok) { onPanel(res.data.panel); run.reload(); } else setError(res.error);
  };

  return (
    <section aria-label="Playbook" className="ab-card" data-playbook={r.playbookId}>
      <div className="ab-body">
        {back}
        <h2 style={{ margin: 0, fontSize: 24, lineHeight: "30px", fontWeight: 700, color: "var(--ink)" }}>{r.title}</h2>
        <span className="caption">{r.categoryLabel} › {r.scenarioLabel} · {r.progress.done} of {r.progress.of} done</span>
        {!r.applies && r.appliesNote && <Notice tone="watch"><strong>{r.appliesNote}</strong></Notice>}
        <ol aria-label="Playbook Steps" style={{ margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {r.items.map((it) => <Step key={it.id} it={it} busy={busy} onConfirm={(id, b) => void confirm(id, b)} onArticle={onArticle} />)}
        </ol>
        {error && <span role="alert" className="gc-err">{error}</span>}
        {r.notice && <div className="pb-info" data-testid="playbook-notice"><InfoIcon /><span>{r.notice}</span></div>}
        <details>
          <summary style={{ cursor: "pointer", fontWeight: 600, minHeight: 28 }}>Escalate and Close Guidance</summary>
          <p style={{ margin: "4px 0" }}><strong>Escalate when:</strong> {r.escalateWhen}</p>
          <p style={{ margin: "4px 0" }}><strong>Close when:</strong> {r.closeWhen}</p>
        </details>
        <span className="caption">{FIXED.playbook}</span>
      </div>
      <section aria-label="Gold Case Reference">
        <div className="ab-head" style={{ borderTop: "1px solid var(--purple-200)" }}><h2 style={{ fontSize: 17 }}>Gold Case Reference</h2></div>
        <div className="ab-body">
          {r.references.length === 0 && <span>No approved Gold Cases are linked to this playbook for your team.</span>}
          {r.references.map((g) => (
            <div key={g.goldCaseId} className="pb-ref" data-reference={g.goldCaseId}>
              <span style={{ fontWeight: 700 }}>{g.goldCaseId} · {g.title}</span>
              <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <SourceChip type={g.sourceType} />
                <StatusPill tone="ok">Approved</StatusPill>
                <button type="button" className="ab-pill ab-pill-solid" style={{ marginLeft: "auto" }} onClick={() => onGold(g.goldCaseId)}>View Gold Case <ExternalIcon color="#fff" /></button>
              </span>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}
