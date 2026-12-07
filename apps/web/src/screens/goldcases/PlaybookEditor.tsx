import { useEffect, useState } from "react";
import type { GoldWriteResponse, PlaybookContent, PlaybookDifference } from "@dairis/contracts";
import { draftPlaybook, getKnowledgeArticle, getGoldTaxonomy, listGoldCases, revisePlaybook, submitPlaybook } from "../../api/client";
import { useSession } from "../../api/session";
import { Link } from "../../router";
import { Button, StatusPill } from "../../ui";
import type { Can } from "./GoldCases";
import { Field, Notice, SourceChip } from "./parts";
import { FIXED, SIGNAL_OPTIONS } from "./goldView";
import {
  emptyBranches, emptyEditor, fromContent, fromDraft, keywordsOf, missingForSubmit, move, newCheck, newStep, parseKeywords, removeAt, replaceAt, setSignalKind, setStepKind, toContent,
  type EditCheck, type EditStep, type EditorState,
} from "./playbookEdit";
import { useLoad } from "./useLoad";
import type { PlaybookSignal } from "@dairis/contracts";

function SignalFields({ idBase, signal, onChange }: { idBase: string; signal: PlaybookSignal; onChange: (s: PlaybookSignal) => void }) {
  return (
    <>
      <Field label="How Daisy Checks This" htmlFor={`${idBase}-sig`}>
        <select id={`${idBase}-sig`} value={signal.kind} onChange={(e) => onChange(setSignalKind(signal, e.target.value as PlaybookSignal["kind"]))}>
          {SIGNAL_OPTIONS.map((o) => <option key={o.kind} value={o.kind}>{o.label}</option>)}
        </select>
      </Field>
      {(signal.kind === "customer_said" || signal.kind === "agent_said") && (
        <Field label="Keywords" htmlFor={`${idBase}-kw`} hint="Separate words with commas. Any one of them counts.">
          <input id={`${idBase}-kw`} type="text" defaultValue={keywordsOf(signal)} onChange={(e) => onChange({ kind: signal.kind, any: parseKeywords(e.target.value) } as PlaybookSignal)} />
        </Field>
      )}
    </>
  );
}

function ItemExtras({ idBase, v, onChange }: { idBase: string; v: { doneLabel: string | null; detail: string | null; articleId: string | null }; onChange: (patch: { doneLabel?: string | null; detail?: string | null; articleId?: string | null }) => void }) {
  const art = useLoad(() => (v.articleId ? getKnowledgeArticle(v.articleId.trim()) : Promise.resolve({ ok: false as const, status: 0, error: "", unavailable: false })), `art-${v.articleId ?? ""}`);
  return (
    <>
      <Field label="Shown in So Far As" htmlFor={`${idBase}-done`} hint="Short wording for the Agent Brief once this is done, e.g. Identity verified">
        <input id={`${idBase}-done`} type="text" value={v.doneLabel ?? ""} maxLength={80} onChange={(e) => onChange({ doneLabel: e.target.value })} />
      </Field>
      <Field label="Instruction" htmlFor={`${idBase}-detail`} hint="Shown to the agent while this is the current step">
        <textarea id={`${idBase}-detail`} rows={2} value={v.detail ?? ""} maxLength={400} onChange={(e) => onChange({ detail: e.target.value })} />
      </Field>
      <Field label="Knowledge Article" htmlFor={`${idBase}-art`} hint={v.articleId ? (art.data ? `Opens: ${art.data.title}` : art.state === "loading" ? "Checking the article…" : "No approved article has this ID") : "Optional. Enter an article ID such as KB-3101"}>
        <input id={`${idBase}-art`} type="text" value={v.articleId ?? ""} maxLength={20} onChange={(e) => onChange({ articleId: e.target.value })} />
      </Field>
    </>
  );
}

const Mover = ({ i, n, onMove, onRemove, what }: { i: number; n: number; onMove: (d: -1 | 1) => void; onRemove: () => void; what: string }) => (
  <span className="gc-row" style={{ gap: 6 }}>
    <button type="button" className="gc-iconbtn" disabled={i === 0} onClick={() => onMove(-1)} aria-label={`Move ${what} Up`}>Up</button>
    <button type="button" className="gc-iconbtn" disabled={i === n - 1} onClick={() => onMove(1)} aria-label={`Move ${what} Down`}>Down</button>
    <button type="button" className="gc-iconbtn" onClick={onRemove} aria-label={`Remove ${what}`}>Remove</button>
  </span>
);

/** Creates a playbook (reviewers only) or, with `revise`, edits an existing one as a new version. Airis drafts; the person decides. */
export function PlaybookEditor({ can, onDone, revise, onCancel }: { can: Can; onDone: () => void; revise?: { id: string; content: PlaybookContent }; onCancel?: () => void }) {
  const session = useSession();
  const tax = useLoad(getGoldTaxonomy, "taxonomy");
  const [s, setS] = useState<EditorState>(() => (revise ? fromContent(revise.content) : emptyEditor()));
  const [diffs, setDiffs] = useState<PlaybookDifference[]>([]);
  const [meta, setMeta] = useState<string | null>(null);
  const [draftN, setDraftN] = useState(0);
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<GoldWriteResponse | null>(null);
  const set = (patch: Partial<EditorState>) => setS((p) => ({ ...p, ...patch }));

  useEffect(() => {
    if (revise || !tax.data || s.teamScope.length) return;
    const all = tax.data.teams;
    set({ teamScope: session?.team && all.includes(session.team) ? [session.team] : all });
  }, [tax.data, revise, session?.team, s.teamScope.length]);

  const cases = useLoad(() => (s.categoryId ? listGoldCases({ categoryId: s.categoryId, status: "approved" }) : Promise.resolve({ ok: true as const, status: 200, data: { total: 0, items: [] } })), `cases-${s.categoryId}`);
  const cat = tax.data?.categories.find((c) => c.id === s.categoryId);

  if (!can.review) return <Notice tone="alert">You do not have permission to review Gold Cases, so you cannot create playbooks.</Notice>;
  if (sent) {
    return (
      <div role="status" className="gc-notice gc-notice-ok" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <strong style={{ fontSize: 17 }}>Sent to {sent.assignedReviewer ?? "a reviewer"} for review</strong>
        <span>{sent.id} is waiting as version {sent.version}.</span>
        <span className="gc-row"><Link to={`/gold-cases/playbooks/${sent.id}`} style={{ fontWeight: 700 }}>Open {sent.id}</Link><Link to="/gold-cases/playbooks">Back to Playbooks</Link></span>
      </div>
    );
  }

  const gaps = emptyBranches(s.steps);
  const missing = missingForSubmit(s);
  const diffStepIds = new Set(diffs.map((d) => d.stepId));
  const toggleCase = (id: string) => set({ goldCaseIds: s.goldCaseIds.includes(id) ? s.goldCaseIds.filter((x) => x !== id) : [...s.goldCaseIds, id] });

  const draft = async () => {
    setDrafting(true); setDraftError(null);
    const r = await draftPlaybook({ categoryId: s.categoryId, scenarioId: s.scenarioId, goldCaseIds: s.goldCaseIds });
    setDrafting(false);
    if (!r.ok) { setDraftError(r.error); return; }
    setS((p) => fromDraft(p, r.data));
    setDiffs(r.data.differences);
    setDraftN((n) => n + 1);
    setMeta(`Drafted by Airis · Confidence ${Math.round(r.data.confidence * 100)}% · Review every line before you submit`);
  };

  const submit = async () => {
    setBusy(true); setError(null);
    const body = toContent(s);
    const r = revise ? await revisePlaybook(revise.id, { ...body, resolvedDifferences: diffs }) : await submitPlaybook({ ...body, resolvedDifferences: diffs });
    setBusy(false);
    if (r.ok) { setSent(r.data); onDone(); } else setError(r.error);
  };

  const setStep = (i: number, step: EditStep) => set({ steps: replaceAt(s.steps, i, step) });
  const setCheck = (i: number, c: EditCheck) => set({ verify: replaceAt(s.verify, i, c) });

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!missing.length && !busy) void submit(); }} noValidate style={{ display: "flex", flexDirection: "column", gap: 12 }} aria-label="Playbook Editor">
      {!revise && <h2 style={{ margin: 0, fontSize: 20, color: "var(--ink)" }}>New Playbook</h2>}
      <Notice tone="info">{FIXED.playbook}</Notice>

      <section className="gc-card" aria-label="Category and Linked Gold Cases">
        <div className="gc-toolbar">
          <Field label="Category" htmlFor="pe-category">
            <select id="pe-category" value={s.categoryId} onChange={(e) => set({ categoryId: e.target.value, scenarioId: "", goldCaseIds: [] })} disabled={!!revise}>
              <option value="">Select a category…</option>
              {tax.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Scenario" htmlFor="pe-scenario">
            <select id="pe-scenario" value={s.scenarioId} onChange={(e) => set({ scenarioId: e.target.value })} disabled={!cat || !!revise}>
              <option value="">Select a scenario…</option>
              {cat?.scenarios.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </Field>
        </div>
        {s.categoryId && (
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="gc-label">Link Approved Gold Cases</legend>
            <div className="caption">Only approved cases in {cat?.label ?? "this category"} can be linked.</div>
            {cases.state === "loading" && !cases.data && <span role="status">Loading Gold Cases…</span>}
            {cases.state === "error" && !cases.data && <span role="alert" className="gc-err">{cases.error}</span>}
            {cases.data && cases.data.items.length === 0 && <span>No approved Gold Cases in this category yet.</span>}
            {cases.data?.items.map((g) => (
              <label key={g.id} className="gc-check-row" style={{ fontWeight: 400, alignItems: "flex-start", padding: "4px 0" }}>
                <input type="checkbox" checked={s.goldCaseIds.includes(g.id)} onChange={() => toggleCase(g.id)} style={{ marginTop: 3 }} />
                <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><strong>{g.id}</strong> {g.title} <span className="caption">· {g.scenarioLabel}</span> <SourceChip type={g.sourceType} /></span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="gc-row">
          <Button variant="secondary" disabled={!s.categoryId || !s.scenarioId || s.goldCaseIds.length === 0 || drafting} aria-busy={drafting || undefined} onClick={() => void draft()}>{drafting ? "Drafting" : "Draft With Airis"}</Button>
          {meta && <span role="status" className="caption">{meta}</span>}
        </div>
        {draftError && <span role="alert" className="gc-err">{draftError}</span>}
      </section>

      {(diffs.length > 0 || gaps.length > 0) && (
        <section className="gc-card" aria-label="Where the Linked Cases Differ" style={{ borderColor: "#E0A526" }}>
          <h2>Where the Linked Cases Differ</h2>
          <span className="caption">Say when each path applies. Submit for Review stays off until every path has an answer.</span>
          {diffs.map((d) => {
            const i = s.steps.findIndex((x) => x.id === d.stepId);
            const step = s.steps[i];
            return (
              <div key={d.id} className="gc-step" data-diff={d.id}>
                <strong>{d.topic}</strong>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {d.options.map((o, k) => <li key={k}><strong>{o.goldCaseId}</strong> <SourceChip type={o.sourceType} /> {o.action}</li>)}
                </ul>
                {step?.branches.map((b, bi) => {
                  const empty = !b.when.trim();
                  return (
                    <div key={bi} className="gc-step" data-gap={empty} data-branch-gap={empty || undefined}>
                      <div className="gc-row" style={{ justifyContent: "space-between" }}><strong>Path {bi + 1} · {b.then}</strong>{empty ? <StatusPill tone="watch">Needs an Answer</StatusPill> : <StatusPill tone="ok">Answered</StatusPill>}</div>
                      <Field label="When does this path apply?" htmlFor={`pe-diff-${d.id}-${bi}`}>
                        <input id={`pe-diff-${d.id}-${bi}`} type="text" value={b.when} aria-invalid={empty} onChange={(e) => setStep(i, { ...step, branches: replaceAt(step.branches, bi, { ...b, when: e.target.value }) })} />
                      </Field>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {gaps.length > 0 && diffs.length === 0 && <span role="status">{gaps.length} {gaps.length === 1 ? "path needs" : "paths need"} an answer in the steps below.</span>}
        </section>
      )}

      <section className="gc-card" aria-label="Playbook Content" key={draftN}>
        <Field label="Title" htmlFor="pe-title"><input id="pe-title" type="text" value={s.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} /></Field>

        <h2>When It Applies</h2>
        <Field label="When It Applies" htmlFor="pe-applies"><textarea id="pe-applies" rows={2} value={s.appliesWhen} maxLength={600} onChange={(e) => set({ appliesWhen: e.target.value })} /></Field>

        <h2>What the Agent Must Verify</h2>
        {s.verify.map((v, i) => (
          <div key={v.id} className="gc-step" data-verify={i}>
            <div className="gc-row" style={{ justifyContent: "space-between" }}><strong>Check {i + 1}</strong><Mover i={i} n={s.verify.length} what={`Check ${i + 1}`} onMove={(d) => set({ verify: move(s.verify, i, d) })} onRemove={() => set({ verify: removeAt(s.verify, i) })} /></div>
            <Field label={`Check ${i + 1} Text`} htmlFor={`pe-v${i}-text`}><input id={`pe-v${i}-text`} type="text" value={v.text} maxLength={200} onChange={(e) => setCheck(i, { ...v, text: e.target.value })} /></Field>
            <SignalFields idBase={`pe-v${i}`} signal={v.signal} onChange={(sig) => setCheck(i, { ...v, signal: sig })} />
            <ItemExtras idBase={`pe-v${i}`} v={v} onChange={(patch) => setCheck(i, { ...v, ...patch })} />
          </div>
        ))}
        {s.verify.length < 6 && <div><Button variant="secondary" onClick={() => set({ verify: [...s.verify, newCheck()] })}>Add a Check</Button></div>}

        <h2>Steps</h2>
        {s.steps.map((st, i) => (
          <div key={st.id} className="gc-step" data-step-index={i} data-gap={st.branches.some((b) => !b.when.trim()) || undefined}>
            <div className="gc-row" style={{ justifyContent: "space-between" }}><strong>Step {i + 1}</strong><Mover i={i} n={s.steps.length} what={`Step ${i + 1}`} onMove={(d) => set({ steps: move(s.steps, i, d) })} onRemove={() => set({ steps: removeAt(s.steps, i) })} /></div>
            <div className="gc-toolbar">
              <Field label={`Step ${i + 1} Type`} htmlFor={`pe-s${i}-kind`}>
                <select id={`pe-s${i}-kind`} value={st.kind} onChange={(e) => setStep(i, setStepKind(st, e.target.value as "step" | "decision"))}>
                  <option value="step">Step</option><option value="decision">Decision With Paths</option>
                </select>
              </Field>
              <div style={{ flex: "1 1 280px" }}><Field label={`Step ${i + 1} Text`} htmlFor={`pe-s${i}-text`}><input id={`pe-s${i}-text`} type="text" value={st.text} maxLength={200} onChange={(e) => setStep(i, { ...st, text: e.target.value })} /></Field></div>
            </div>
            {st.kind === "step" && <SignalFields idBase={`pe-s${i}`} signal={st.signal} onChange={(sig) => setStep(i, { ...st, signal: sig })} />}
            <ItemExtras idBase={`pe-s${i}`} v={st} onChange={(patch) => setStep(i, { ...st, ...patch })} />
            {st.kind === "decision" && (
              <>
                {st.branches.map((b, bi) => {
                  const empty = !b.when.trim();
                  const inPanel = diffStepIds.has(st.id);
                  return (
                    <div key={bi} className="gc-step" data-gap={empty && !inPanel ? true : undefined}>
                      <div className="gc-row" style={{ justifyContent: "space-between" }}>
                        <strong>Path {bi + 1}</strong>
                        <button type="button" className="gc-iconbtn" disabled={st.branches.length <= 2} onClick={() => setStep(i, { ...st, branches: removeAt(st.branches, bi) })} aria-label={`Remove Path ${bi + 1} of Step ${i + 1}`}>Remove</button>
                      </div>
                      {!inPanel && (
                        <Field label="When does this path apply?" htmlFor={`pe-s${i}-b${bi}-when`}>
                          <input id={`pe-s${i}-b${bi}-when`} type="text" value={b.when} aria-invalid={empty} maxLength={200} onChange={(e) => setStep(i, { ...st, branches: replaceAt(st.branches, bi, { ...b, when: e.target.value }) })} />
                        </Field>
                      )}
                      {inPanel && <span className="caption">Say when this path applies in Where the Linked Cases Differ above.</span>}
                      <Field label={`What to do on path ${bi + 1} of step ${i + 1}`} htmlFor={`pe-s${i}-b${bi}-then`}>
                        <input id={`pe-s${i}-b${bi}-then`} type="text" value={b.then} maxLength={300} onChange={(e) => setStep(i, { ...st, branches: replaceAt(st.branches, bi, { ...b, then: e.target.value }) })} />
                      </Field>
                    </div>
                  );
                })}
                <div><Button variant="secondary" onClick={() => setStep(i, { ...st, branches: [...st.branches, { when: "", then: "", goldCaseIds: [] }] })}>Add a Path</Button></div>
              </>
            )}
          </div>
        ))}
        {s.steps.length < 10 && <div className="gc-row"><Button variant="secondary" onClick={() => set({ steps: [...s.steps, newStep("step")] })}>Add a Step</Button><Button variant="secondary" onClick={() => set({ steps: [...s.steps, newStep("decision")] })}>Add a Decision</Button></div>}

        <h2>Escalate When</h2>
        <Field label="Escalate When" htmlFor="pe-escalate"><textarea id="pe-escalate" rows={2} value={s.escalateWhen} maxLength={600} onChange={(e) => set({ escalateWhen: e.target.value })} /></Field>
        <h2>Close When</h2>
        <Field label="Close When" htmlFor="pe-close"><textarea id="pe-close" rows={2} value={s.closeWhen} maxLength={600} onChange={(e) => set({ closeWhen: e.target.value })} /></Field>

        <Field label="Notice" htmlFor="pe-notice" hint="One short guardrail shown under the checklist, e.g. Proceed with activation only after consent."><input id="pe-notice" type="text" value={s.notice} maxLength={200} onChange={(e) => set({ notice: e.target.value })} /></Field>

        <h2>Team Scope</h2>
        <div className="gc-row">
          {(tax.data?.teams ?? []).map((t) => (
            <label key={t} className="gc-check-row"><input type="checkbox" checked={s.teamScope.includes(t)} onChange={() => set({ teamScope: s.teamScope.includes(t) ? s.teamScope.filter((x) => x !== t) : [...s.teamScope, t] })} />{t}</label>
          ))}
        </div>
      </section>

      {missing.length > 0 && <span className="caption" role="status" data-testid="still-needed">Still needed: {missing.join(" · ")}</span>}
      {error && <div role="alert" className="gc-notice gc-notice-alert"><strong>{error}</strong></div>}
      <div className="gc-row">
        <Button type="submit" disabled={missing.length > 0 || busy} aria-busy={busy || undefined}>{busy ? "Sending" : "Submit for Review"}</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
