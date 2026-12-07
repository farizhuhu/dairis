import { useState } from "react";
import type { AgentGuidance, ChecklistItemState } from "@dairis/contracts";
import { Button, StatusPill } from "../../ui";
import { SourceChip } from "./parts";
import { FIXED } from "./goldView";

const KNOWN: Record<string, string> = { conversation: "From Conversation", system: "From System Data", agent: "Confirmed by You" };
const LINE: React.CSSProperties = { margin: 0, fontSize: 14 };

function Tick({ item }: { item: ChecklistItemState }) {
  const done = item.status === "done";
  const next = item.status === "next" || item.status === "confirm";
  return (
    <span aria-hidden="true" style={{ flex: "none", width: 20, height: 20, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", marginTop: 2, fontSize: 12, fontWeight: 700,
      background: done ? "var(--status-ok-strong)" : next ? "var(--purple)" : "#fff", color: done || next ? "#fff" : "var(--ink-muted)", border: done || next ? "none" : "1.5px solid var(--line-strong)" }}>
      {done ? "✓" : next ? "›" : ""}
    </span>
  );
}

/**
 * Gold Case Guidance in the Airis column. It renders AirisPanel.guidance as the API sends it: the Next Step, the checklist, and the cases
 * it came from. Daisy decides what is done; this card only asks the agent to confirm what Daisy cannot check.
 */
export function GuidanceCard({ guidance, onConfirm }: { guidance: AgentGuidance; onConfirm: (itemId: string, branch?: number) => Promise<string | null> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pb = guidance.playbook;
  const next = pb?.next ?? null;

  const confirm = async (itemId: string, branch?: number) => {
    setBusy(true); setError(null);
    const e = await onConfirm(itemId, branch);
    setBusy(false);
    if (e) setError(e);
  };

  return (
    <section aria-label="Gold Case Guidance" className="gc-gcard">
      <h2>
        <span>Gold Case Guidance</span>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-muted)" }}>{guidance.categoryLabel} › {guidance.scenarioLabel}</span>
      </h2>

      {pb && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <strong style={{ fontSize: 15 }}>Playbook · {pb.title}</strong>
            <span className="caption">Built from {pb.citations.map((c) => c.goldCaseId).join(", ")} · {FIXED.playbook}</span>
          </div>
          <div className="gc-next" data-next={next?.id ?? "none"}>
            <span style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: 0.2, color: "var(--status-info-ink)" }}>Next Step</span>
            {next ? (
              <>
                <strong style={{ fontSize: 15 }}>{next.text}</strong>
                {next.kind === "decision" ? (
                  <>
                    <span className="caption">Daisy cannot tell which path applies. Choose the one that fits this chat.</span>
                    <div className="gc-btn-wrap">
                      {next.branches.map((b, i) => (
                        <Button key={i} variant="secondary" disabled={busy} onClick={() => void confirm(next.id, i)} style={{ borderRadius: 12, minHeight: 44, flex: "1 1 140px" }}>
                          <span style={{ display: "block", fontWeight: 700 }}>{b.when}</span>
                          <span style={{ display: "block", fontWeight: 400, fontSize: 13 }}>{b.then}</span>
                        </Button>
                      ))}
                    </div>
                  </>
                ) : next.needsAgentConfirmation ? (
                  <>
                    <span className="caption">Daisy cannot check this from the conversation or system records. Confirm it when you have done it.</span>
                    <div><Button disabled={busy} aria-busy={busy || undefined} onClick={() => void confirm(next.id)} style={{ borderRadius: 999 }}>Confirm</Button></div>
                  </>
                ) : (
                  <span className="caption">Daisy ticks this itself from the conversation or system records.</span>
                )}
                {next.stpCandidate && <span><StatusPill tone="info">{FIXED.stp}</StatusPill></span>}
              </>
            ) : <strong style={{ fontSize: 15 }}>Every step is done</strong>}
            {error && <span role="alert" className="gc-err">{error}</span>}
          </div>

          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
            style={{ alignSelf: "flex-start", minHeight: 40, border: "1.5px solid var(--purple)", borderRadius: 999, background: "#fff", color: "var(--status-info-ink)", fontWeight: 700, padding: "0 16px", fontSize: 14 }}>
            {open ? "Hide Full Checklist" : "Show Full Checklist"} ({pb.progress.done} of {pb.progress.of} Done)
          </button>
          {open && (
            <ol aria-label="Full Checklist" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              {pb.items.map((it) => (
                <li key={it.id} data-item={it.id} data-status={it.status} style={{ display: "flex", gap: 8 }}>
                  <Tick item={it} />
                  <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                    <span style={{ fontWeight: it.status === "next" || it.status === "confirm" ? 700 : 400 }}>{it.text}</span>
                    {it.status === "done" && it.doneBy && <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}><StatusPill tone="ok">{KNOWN[it.doneBy]}</StatusPill>{it.chosenBranch !== null && it.branches[it.chosenBranch] && <span className="caption">Path: {it.branches[it.chosenBranch].when}</span>}</span>}
                    {it.status === "done" && it.evidence && <span className="caption">{it.evidence}</span>}
                    {it.status !== "done" && <span className="caption">{it.status === "next" || it.status === "confirm" ? "Next" : "Not Yet"} · {it.section === "verify" ? "Verify" : it.kind === "decision" ? "Decision" : "Step"}</span>}
                    {it.stpCandidate && <span><StatusPill tone="info">{FIXED.stp}</StatusPill></span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <p style={LINE}><strong>Escalate when:</strong> {pb.escalateWhen}</p>
          <p style={LINE}><strong>Close when:</strong> {pb.closeWhen}</p>
        </>
      )}

      {guidance.goldCases.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <strong style={{ fontSize: 15 }}>Approved Examples</strong>
          {guidance.goldCases.map((c) => (
            <div key={c.goldCaseId} className="gc-cite" data-citation={c.goldCaseId}>
              <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <strong>{c.goldCaseId}</strong><SourceChip type={c.sourceType} label={c.sourceLabel} />
              </span>
              <span style={{ fontWeight: 600 }}>{c.title}</span>
              <details>
                <summary style={{ cursor: "pointer", fontWeight: 600, color: "var(--status-info-ink)", minHeight: 28 }}>{c.realCase ? "Show How It Was Handled" : "Show the Worked Example"}</summary>
                <span style={{ display: "block", marginTop: 4 }}><strong>Applies when:</strong> {c.appliesWhen}</span>
                <span style={{ display: "block", whiteSpace: "pre-line" }}><strong>{c.realCase ? "Handling:" : "Suggested handling:"}</strong> {c.recommendedHandling}</span>
              </details>
            </div>
          ))}
        </div>
      )}
      {!pb && guidance.goldCases.length === 0 && <span>No approved guidance for this scenario yet.</span>}
    </section>
  );
}
