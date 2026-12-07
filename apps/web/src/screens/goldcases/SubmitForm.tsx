import { useEffect, useRef, useState } from "react";
import type { GoldCaseContent, GoldCaseSource, GoldPrefill, GoldVersionView, GoldWriteResponse, IdentifierFindings } from "@dairis/contracts";
import { getGoldPrefill, getGoldSources, getGoldTaxonomy, reviseGoldCase, submitGoldCase } from "../../api/client";
import { useSession } from "../../api/session";
import { Link } from "../../router";
import { Button, StatusPill } from "../../ui";
import type { Can } from "./GoldCases";
import { Block, Field, Notice } from "./parts";
import { FIXED, SOURCE_TYPE_OPTIONS } from "./goldView";
import { useLoad } from "./useLoad";

const MAX_FILE = 50 * 1024;
const KIND: Record<string, string> = { nric: "an NRIC", phone: "a phone number", email: "an email address", postcode: "a postcode", customer_name: "a customer name" };

type Revise = { id: string; version: GoldVersionView; sourceType: GoldCaseSource };

/** The new-submission page: reads sourceType and sourceRef from the URL when a nomination button sent the person here. */
export function SubmitForm({ can, onDone }: { can: Can; onDone: () => void }) {
  const params = new URLSearchParams(location.search);
  const st = params.get("sourceType");
  const sourceType = st === "qa_interaction" || st === "resolved_case" ? st : null;
  const sourceRef = params.get("sourceRef");
  return (
    <section className="gc-card" aria-label="New Submission">
      <h2>New Gold Case Submission</h2>
      <GoldCaseForm can={can} initial={sourceType && sourceRef ? { sourceType, sourceRef } : undefined} onSent={onDone} />
    </section>
  );
}

type Sent = GoldWriteResponse;

/** One form for all three source types. Used for a new submission and, with `revise`, for Edit and Resubmit. */
export function GoldCaseForm({ can, initial, revise, onSent, onCancel }: {
  can: Can; initial?: { sourceType: "qa_interaction" | "resolved_case"; sourceRef: string }; revise?: Revise; onSent?: (r: Sent) => void; onCancel?: () => void;
}) {
  const session = useSession();
  const tax = useLoad(getGoldTaxonomy, "taxonomy");
  const [sourceType, setSourceType] = useState<GoldCaseSource>(revise?.sourceType ?? initial?.sourceType ?? "resolved_case");
  const [picked, setPicked] = useState(!!initial || sourceType === "authored_example");
  const [sourceRef, setSourceRef] = useState<string>(initial?.sourceRef ?? "");
  const [prefill, setPrefill] = useState<GoldPrefill | null>(null);
  const [prefillError, setPrefillError] = useState<string | null>(null);
  const v = revise?.version.content;
  const [categoryId, setCategoryId] = useState(v?.categoryId ?? "");
  const [scenarioId, setScenarioId] = useState(v?.scenarioId ?? "");
  const [title, setTitle] = useState(v?.title ?? "");
  const [handling, setHandling] = useState(v?.recommendedHandling ?? "");
  const [appliesWhen, setAppliesWhen] = useState(v?.appliesWhen ?? "");
  const [example, setExample] = useState(v?.exampleContent ?? "");
  const [fileName, setFileName] = useState<string | null>(v?.exampleFileName ?? null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [highlights, setHighlights] = useState<string[]>(v?.highlights ?? []);
  const [notes, setNotes] = useState(v?.reviewerNotes ?? "");
  const [teams, setTeams] = useState<string[]>(v?.teamScope ?? []);
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [findings, setFindings] = useState<IdentifierFindings["findings"]>([]);
  const [sent, setSent] = useState<Sent | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Default team scope: the person's own team when it is one of the choices, otherwise all teams.
  useEffect(() => {
    if (revise || !tax.data || teams.length) return;
    const all = tax.data.teams;
    setTeams(session?.team && all.includes(session.team) ? [session.team] : all);
  }, [tax.data, revise, session?.team, teams.length]);

  // Source picker for real cases.
  const sources = useLoad(() => getGoldSources(sourceType === "qa_interaction" ? "qa_interaction" : "resolved_case"), `src-${sourceType}`, 0);
  const showPicker = !revise && !initial && sourceType !== "authored_example";

  // Prefill when a source is chosen or arrived in the URL.
  useEffect(() => {
    if (revise || sourceType === "authored_example" || !sourceRef) { setPrefill(null); return; }
    let live = true;
    setPrefillError(null);
    void getGoldPrefill(sourceType, sourceRef).then((r) => {
      if (!live) return;
      if (r.ok) {
        setPrefill(r.data);
        if (r.data.categoryId) setCategoryId(r.data.categoryId);
        if (r.data.scenarioId) setScenarioId(r.data.scenarioId);
        setHighlights([]);
      } else { setPrefill(null); setPrefillError(r.error); }
    });
    return () => { live = false; };
  }, [sourceType, sourceRef, revise]);

  if (!can.submit) return <Notice tone="alert">You do not have permission to submit Gold Cases.</Notice>;
  if (sent) {
    return (
      <div role="status" className="gc-notice gc-notice-ok" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <strong style={{ fontSize: 17 }}>Sent to {sent.assignedReviewer ?? "a reviewer"} for review</strong>
        <span>{sent.id} is waiting as version {sent.version}. A high QA score or a good result never publishes it by itself.</span>
        <span className="gc-row"><Link to={`/gold-cases/${sent.id}`} style={{ fontWeight: 700 }}>Open {sent.id}</Link><Link to="/gold-cases">Back to Library</Link></span>
      </div>
    );
  }

  const cat = tax.data?.categories.find((c) => c.id === categoryId);
  const authored = sourceType === "authored_example";
  const isQa = sourceType === "qa_interaction";
  const turns = revise ? revise.version.highlightedTurns : prefill?.turns ?? [];
  const evidence = revise ? revise.version.evidence : prefill?.evidence ?? null;
  const ready = !!categoryId && !!scenarioId && title.trim().length >= 5 && handling.trim().length >= 20 && appliesWhen.trim().length >= 10 && teams.length > 0 && removed
    && (!authored || example.trim().length >= 20) && (!isQa || highlights.length > 0) && (revise || authored || !!prefill);

  const onFile = (file: File | undefined) => {
    setFileError(null);
    if (!file) return;
    if (!/\.(txt|md)$/i.test(file.name)) { setFileError("Upload a .txt or .md file"); return; }
    if (file.size > MAX_FILE) { setFileError("That file is larger than 50 KB. Upload a smaller one."); return; }
    const reader = new FileReader();
    reader.onload = () => { setExample(String(reader.result ?? "")); setFileName(file.name); };
    reader.onerror = () => setFileError("That file could not be read");
    reader.readAsText(file);
  };

  const submit = async () => {
    setBusy(true); setError(null); setFindings([]);
    const content: GoldCaseContent = {
      categoryId, scenarioId, title: title.trim(), recommendedHandling: handling.trim(), appliesWhen: appliesWhen.trim(),
      exampleContent: authored ? example.trim() : null, exampleFileName: authored ? fileName : null,
      highlights: isQa ? highlights : [], reviewerNotes: notes.trim() || null, teamScope: teams, identifiersRemoved: true,
    };
    const r = revise ? await reviseGoldCase(revise.id, content) : await submitGoldCase({ ...content, sourceType, sourceRef: authored ? null : sourceRef });
    setBusy(false);
    if (r.ok) { setSent(r.data); onSent?.(r.data); return; }
    const body = r.body as Partial<IdentifierFindings> | undefined;
    if (r.status === 422 && Array.isArray(body?.findings)) { setFindings(body.findings); setError(body.error ?? "Remove customer identifiers before submitting"); }
    else setError(r.error);
  };

  const fieldFindings = (f: string) => findings.filter((x) => x.field === f);
  const findingText = (f: string) => { const hits = fieldFindings(f); return hits.length ? hits.map((h) => `Found ${KIND[h.kind] ?? h.kind} (${h.match}). Remove it before submitting.`).join(" ") : null; };
  const known = new Set(["title", "recommendedHandling", "appliesWhen", "exampleContent", "reviewerNotes"]);
  const other = findings.filter((f) => !known.has(f.field));

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void submit(); }} style={{ display: "flex", flexDirection: "column", gap: 12 }} noValidate>
      <Notice tone="info">{FIXED.submit}</Notice>

      {!revise && !initial && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="gc-label">Where Did This Come From</legend>
          <div className="gc-row" role="radiogroup" aria-label="Source Type">
            {SOURCE_TYPE_OPTIONS.map((o) => (
              <label key={o.value} className="gc-check-row" style={{ border: `1.5px solid ${sourceType === o.value ? "var(--purple)" : "var(--line)"}`, borderRadius: 8, padding: "0 12px", background: sourceType === o.value ? "var(--purple-100)" : "#fff" }}>
                <input type="radio" name="source-type" value={o.value} checked={sourceType === o.value} onChange={() => { setSourceType(o.value); setSourceRef(""); setPrefill(null); setPicked(o.value === "authored_example"); }} />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {showPicker && (
        <Field label={sourceType === "qa_interaction" ? "Choose a QA Reviewed Interaction" : "Choose a Resolved Case"} htmlFor="gc-source">
          {sources.state === "loading" && !sources.data ? <span role="status">Loading…</span> : sources.state === "error" && !sources.data ? <Block kind="error" title="Could Not Load the Sources" text={sources.error} onRetry={sources.reload} /> : (
            <select id="gc-source" value={sourceRef} onChange={(e) => { setSourceRef(e.target.value); setPicked(!!e.target.value); }}>
              <option value="">Select one…</option>
              {sources.data?.sources.map((s) => <option key={s.ref} value={s.ref}>{s.label} · {s.date}</option>)}
            </select>
          )}
        </Field>
      )}
      {sourceType !== "authored_example" && sourceRef && !revise && (
        <div className="gc-row">
          {prefill ? <><StatusPill tone="info">{sourceType === "qa_interaction" ? "Real Case · QA Reviewed" : "Real Case · Resolved"}</StatusPill><strong>{prefill.sourceLabel}</strong></> : prefillError ? <span role="alert" className="gc-err">{prefillError}</span> : <span role="status">Loading the source…</span>}
        </div>
      )}
      {authored && !revise && <Notice tone="info">This is a worked example written by a person. Agents will see it labelled as an authored example, never as a real customer outcome.</Notice>}

      {(picked || revise) && (
        <>
          {evidence && (evidence.qaScore !== null || evidence.reviewerNotes) && (
            <section className="gc-card" aria-label="Evidence" style={{ background: "var(--grey-100)" }}>
              <h2>Evidence <span className="caption" style={{ fontWeight: 400 }}>· Read only</span></h2>
              {evidence.qaScore !== null && <div className="gc-row"><StatusPill tone="info">{`QA Score ${evidence.qaScore} / ${evidence.maxScore ?? 100}`}</StatusPill><span className="caption">Evidence only · It does not publish anything</span></div>}
              {evidence.reviewerNotes && <p style={{ margin: 0 }}><strong>QA reviewer notes:</strong> {evidence.reviewerNotes}</p>}
            </section>
          )}

          {isQa && turns.length > 0 && (
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="gc-label">Highlight the Turns That Show Good Handling</legend>
              <div className="caption" style={{ marginBottom: 4 }}>Select at least one.{revise ? " The highlighted turns stay as submitted." : ""}</div>
              {turns.map((t) => {
                const on = highlights.includes(t.id);
                return (
                  <div key={t.id} className="gc-turn" data-hot={on}>
                    <label>
                      <input type="checkbox" style={{ width: 20, height: 20, accentColor: "var(--purple)", marginTop: 2 }} checked={on} disabled={!!revise}
                        onChange={() => setHighlights(on ? highlights.filter((x) => x !== t.id) : [...highlights, t.id])} aria-label={`Highlight turn ${t.id}, ${t.who}`} />
                      <span style={{ flex: "0 0 30px", color: "var(--ink-muted)" }}>{t.id}</span>
                      <span style={{ flex: "0 0 74px", fontWeight: 600 }}>{t.who}</span>
                      <span>{t.text}</span>
                    </label>
                  </div>
                );
              })}
              {findings.some((f) => f.field === "highlightedTurns" || f.field === "highlights") && <span role="alert" className="gc-err">{findingText("highlightedTurns") ?? findingText("highlights")}</span>}
            </fieldset>
          )}

          <div className="gc-toolbar">
            <Field label="Category" htmlFor="gc-category">
              <select id="gc-category" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setScenarioId(""); }}>
                <option value="">Select a category…</option>
                {tax.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="Scenario" htmlFor="gc-scenario">
              <select id="gc-scenario" value={scenarioId} onChange={(e) => setScenarioId(e.target.value)} disabled={!cat}>
                <option value="">Select a scenario…</option>
                {cat?.scenarios.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </Field>
          </div>

          <Field label="Title" htmlFor="gc-title" hint="Short and specific, 5 to 120 characters" error={findingText("title")}>
            <input id="gc-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} aria-invalid={!!findingText("title")} aria-describedby="gc-title-hint" />
          </Field>
          <Field label="When It Applies" htmlFor="gc-applies" hint="Describe the situation, not the customer" error={findingText("appliesWhen")}>
            <textarea id="gc-applies" rows={2} value={appliesWhen} onChange={(e) => setAppliesWhen(e.target.value)} maxLength={600} aria-invalid={!!findingText("appliesWhen")} />
          </Field>
          <Field label="Recommended Handling" htmlFor="gc-handling" hint="What the agent did well. One step per line reads best." error={findingText("recommendedHandling")}>
            <textarea id="gc-handling" rows={5} value={handling} onChange={(e) => setHandling(e.target.value)} maxLength={2000} aria-invalid={!!findingText("recommendedHandling")} />
          </Field>

          {authored && (
            <>
              <Field label="Write the Example" htmlFor="gc-example" hint="Write the worked example here, or upload one file below" error={findingText("exampleContent")}>
                <textarea id="gc-example" rows={6} value={example} onChange={(e) => setExample(e.target.value)} maxLength={6000} aria-invalid={!!findingText("exampleContent")} />
              </Field>
              <div className="gc-field">
                <label htmlFor="gc-file">Upload One File (.txt or .md)</label>
                <span className="caption">Up to 50 KB. The text fills the box above so you can edit it.</span>
                <input id="gc-file" ref={fileInput} type="file" accept=".txt,.md,text/plain,text/markdown" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
                {fileName && <span className="gc-row" role="status"><StatusPill tone="ok">{`Loaded ${fileName}`}</StatusPill><Button variant="ghost" onClick={() => { setFileName(null); setExample(""); }} style={{ minHeight: 36 }}>Remove File</Button></span>}
                {fileError && <span role="alert" className="gc-err">{fileError}</span>}
              </div>
            </>
          )}

          {!authored && (
            <Field label="Note on the Evidence (Optional)" htmlFor="gc-notes" error={findingText("reviewerNotes")}>
              <textarea id="gc-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={600} aria-invalid={!!findingText("reviewerNotes")} />
            </Field>
          )}

          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="gc-label">Team Scope</legend>
            <div className="caption">Agents in these teams see it in Agent Assist.</div>
            <div className="gc-row">
              {(tax.data?.teams ?? []).map((t) => (
                <label key={t} className="gc-check-row"><input type="checkbox" checked={teams.includes(t)} onChange={() => setTeams(teams.includes(t) ? teams.filter((x) => x !== t) : [...teams, t])} />{t}</label>
              ))}
            </div>
          </fieldset>

          {other.length > 0 && <span role="alert" className="gc-err">{other.map((f) => `${f.field}: found ${KIND[f.kind] ?? f.kind} (${f.match}).`).join(" ")}</span>}
          <label className="gc-check-row" style={{ alignItems: "flex-start", paddingTop: 6 }}>
            <input type="checkbox" checked={removed} onChange={(e) => setRemoved(e.target.checked)} style={{ marginTop: 4 }} />
            <span>I removed customer identifiers<span className="caption" style={{ display: "block", fontWeight: 400 }}>No names, NRICs, phone numbers, emails or postcodes. Airis checks again when you submit.</span></span>
          </label>
          {error && <div role="alert" className="gc-notice gc-notice-alert"><strong>{error}</strong></div>}
          <div className="gc-row">
            <Button type="submit" disabled={!ready || busy} aria-busy={busy || undefined}>{busy ? "Sending" : revise ? "Resubmit for Review" : "Submit for Review"}</Button>
            {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
          </div>
        </>
      )}
    </form>
  );
}
