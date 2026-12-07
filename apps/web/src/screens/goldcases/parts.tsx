import type { ReactNode } from "react";
import type { GoldCaseSource, GoldCaseStatus } from "@dairis/contracts";
import { Button, StatusPill } from "../../ui";
import { VERSION_LABEL, dateLabel, sourceChip, statusPills } from "./goldView";

const Svg = ({ children, size = 13 }: { children: ReactNode; size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>{children}</svg>
);
export const CheckIcon = () => <Svg><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>;
export const PencilIcon = () => <Svg><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" /></Svg>;

/** Real cases are solid with a check; authored examples are dashed lavender with a pencil. The same chips appear in the library, detail and Agent Assist. */
export function SourceChip({ type, label }: { type: GoldCaseSource; label?: string }) {
  const c = sourceChip(type);
  return (
    <span className={c.real ? "gc-chip gc-chip-real" : "gc-chip gc-chip-authored"} data-source={type}>
      {c.real ? <CheckIcon /> : <PencilIcon />}{label ?? c.label}
    </span>
  );
}

export function StatusPills({ status, revisionPending, suspended }: { status: GoldCaseStatus; revisionPending?: boolean; suspended?: boolean }) {
  return <span className="gc-pills">{statusPills(status, revisionPending, suspended).map((p) => <StatusPill key={p.label} tone={p.tone}>{p.label}</StatusPill>)}</span>;
}

export function KindChip({ kind }: { kind: "gold_case" | "playbook" }) {
  return <span className="gc-kind">{kind === "gold_case" ? "Gold Case" : "Playbook"}</span>;
}

/** Loading, empty and error states. An error always offers Retry. */
export function Block({ kind, title, text, onRetry }: { kind: "loading" | "empty" | "error"; title: string; text?: string; onRetry?: () => void }) {
  return (
    <div role={kind === "error" ? "alert" : "status"} aria-busy={kind === "loading" || undefined} className="gc-block">
      {kind === "loading" && <span aria-hidden="true" className="wb-spin" />}
      <strong style={{ fontSize: 17, color: "var(--ink)" }}>{title}</strong>
      {text && <span style={{ fontSize: 14 }}>{text}</span>}
      {kind === "error" && onRetry && <Button onClick={onRetry} style={{ minHeight: 40 }}>Retry</Button>}
    </div>
  );
}

/** A labelled field. The label is tied to its control. */
export function Field({ label, htmlFor, hint, error, children }: { label: string; htmlFor: string; hint?: string; error?: string | null; children: ReactNode }) {
  return (
    <div className="gc-field">
      <label htmlFor={htmlFor}>{label}</label>
      {hint && <span className="caption" id={`${htmlFor}-hint`}>{hint}</span>}
      {children}
      {error && <span role="alert" className="gc-err" id={`${htmlFor}-err`}>{error}</span>}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "ok" | "watch" | "alert"; children: ReactNode }) {
  return <div role="note" className={`gc-notice gc-notice-${tone}`}>{children}</div>;
}

type VersionRow = { version: number; status: keyof typeof VERSION_LABEL; submittedBy: string; submittedAt: string; assignedReviewer: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null };

export function VersionHistory({ versions }: { versions: VersionRow[] }) {
  return (
    <section className="gc-card" aria-label="Version History">
      <h2>Version History</h2>
      {versions.slice().sort((a, b) => b.version - a.version).map((v) => (
        <div key={v.version} className="gc-step">
          <div className="gc-row" style={{ justifyContent: "space-between" }}><strong>Version {v.version}</strong><StatusPill tone={VERSION_LABEL[v.status].tone}>{VERSION_LABEL[v.status].label}</StatusPill></div>
          <span className="caption">Submitted by {v.submittedBy} · {dateLabel(v.submittedAt)} · Reviewer {v.assignedReviewer}</span>
          {v.decidedBy && <span className="caption">Decided by {v.decidedBy} · {dateLabel(v.decidedAt)}{v.decisionNote ? ` · ${v.decisionNote}` : ""}</span>}
        </div>
      ))}
    </section>
  );
}

export function AuditTimeline({ history }: { history: { id: string; at: string; action: string; summary: string }[] }) {
  return (
    <section className="gc-card" aria-label="Audit Timeline">
      <h2>Audit Timeline</h2>
      {history.length === 0 ? <span>Nothing recorded yet.</span> : (
        <ol className="gc-timeline">
          {history.map((h) => <li key={h.id}><strong>{h.summary}</strong><span className="caption" style={{ display: "block" }}>{dateLabel(h.at)} · {h.action}</span></li>)}
        </ol>
      )}
    </section>
  );
}
