import { asc, eq, sql } from "drizzle-orm";
import { schema } from "@dairis/db";
import type { AppContext } from "../context.js";

export type Kind = "gold_case" | "playbook";
export type HeaderStatus = "pending_review" | "approved" | "returned" | "withdrawn";
export type VersionStatus = HeaderStatus | "superseded";

export interface Header {
  id: string;
  kind: Kind;
  status: HeaderStatus;
  liveVersion: number | null;
  createdBy: string;
  createdAt: string;
  /** Gold Cases only. */
  sourceType: "qa_interaction" | "resolved_case" | "authored_example" | null;
  sourceRef: string | null;
}

/** One version of a Gold Case or Playbook in one shape. `content` is the stored JSON; `extra` is the highlighted turns and evidence (Gold Case) or the resolved differences (Playbook). */
export interface Ver {
  id: string;
  parentId: string;
  version: number;
  status: VersionStatus;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  content: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extra: any;
  submittedBy: string;
  submittedAt: string;
  assignedReviewer: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

const json = (text: string, fallback: unknown) => {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
};

type GcV = typeof schema.goldCaseVersions.$inferSelect;
type PbV = typeof schema.playbookVersions.$inferSelect;

const fromGc = (v: GcV): Ver => ({ id: v.id, parentId: v.goldCaseId, version: v.version, status: v.status, content: json(v.content, {}), extra: { highlightedTurns: json(v.highlightedTurns, []), evidence: json(v.evidence, { qaScore: null, maxScore: null, reviewerNotes: null }) }, submittedBy: v.submittedBy, submittedAt: v.submittedAt, assignedReviewer: v.assignedReviewer, decidedBy: v.decidedBy, decidedAt: v.decidedAt, decisionNote: v.decisionNote });
const fromPb = (v: PbV): Ver => ({ id: v.id, parentId: v.playbookId, version: v.version, status: v.status, content: json(v.content, {}), extra: { resolvedDifferences: json(v.resolvedDifferences, []) }, submittedBy: v.submittedBy, submittedAt: v.submittedAt, assignedReviewer: v.assignedReviewer, decidedBy: v.decidedBy, decidedAt: v.decidedAt, decisionNote: v.decisionNote });

export function headers(ctx: AppContext, kind: Kind): Header[] {
  if (kind === "gold_case") return ctx.db.select().from(schema.goldCases).orderBy(asc(schema.goldCases.id)).all().map((h) => ({ id: h.id, kind, status: h.status, liveVersion: h.liveVersion, createdBy: h.createdBy, createdAt: h.createdAt, sourceType: h.sourceType, sourceRef: h.sourceRef }));
  return ctx.db.select().from(schema.playbooks).orderBy(asc(schema.playbooks.id)).all().map((h) => ({ id: h.id, kind, status: h.status, liveVersion: h.liveVersion, createdBy: h.createdBy, createdAt: h.createdAt, sourceType: null, sourceRef: null }));
}

export const header = (ctx: AppContext, kind: Kind, id: string): Header | undefined => headers(ctx, kind).find((h) => h.id === id);

/** Versions oldest first. */
export function versionsOf(ctx: AppContext, kind: Kind, id: string): Ver[] {
  if (kind === "gold_case") return ctx.db.select().from(schema.goldCaseVersions).where(eq(schema.goldCaseVersions.goldCaseId, id)).orderBy(asc(schema.goldCaseVersions.version)).all().map(fromGc);
  return ctx.db.select().from(schema.playbookVersions).where(eq(schema.playbookVersions.playbookId, id)).orderBy(asc(schema.playbookVersions.version)).all().map(fromPb);
}

export const liveOf = (h: Header, vs: Ver[]) => (h.liveVersion == null ? undefined : vs.find((v) => v.version === h.liveVersion));
export const pendingOf = (vs: Ver[]) => [...vs].reverse().find((v) => v.status === "pending_review");
export const latestOf = (vs: Ver[]) => vs[vs.length - 1];
/** The version a summary describes: live, else the newest. */
export const shownOf = (h: Header, vs: Ver[]) => liveOf(h, vs) ?? latestOf(vs);

export function nextId(ctx: AppContext, kind: Kind): string {
  const ids = (kind === "gold_case" ? ctx.db.select({ id: schema.goldCases.id }).from(schema.goldCases).all() : ctx.db.select({ id: schema.playbooks.id }).from(schema.playbooks).all()).map((r) => Number(r.id.slice(3)));
  const base = kind === "gold_case" ? 1000 : 2000;
  return `${kind === "gold_case" ? "GC" : "PB"}-${Math.max(base, ...ids) + 1}`;
}

export interface NewVersion {
  parentId: string;
  version: number;
  content: unknown;
  extra: Record<string, unknown>;
  submittedBy: string;
  submittedAt: string;
  assignedReviewer: string;
}

export function insertHeader(ctx: AppContext, kind: Kind, h: { id: string; createdBy: string; createdAt: string; sourceType?: Header["sourceType"]; sourceRef?: string | null }) {
  if (kind === "gold_case") ctx.db.insert(schema.goldCases).values({ id: h.id, sourceType: h.sourceType!, sourceRef: h.sourceRef ?? null, status: "pending_review", liveVersion: null, createdBy: h.createdBy, createdAt: h.createdAt }).run();
  else ctx.db.insert(schema.playbooks).values({ id: h.id, status: "pending_review", liveVersion: null, createdBy: h.createdBy, createdAt: h.createdAt }).run();
}

export function insertVersion(ctx: AppContext, kind: Kind, v: NewVersion) {
  const base = { id: `${v.parentId}-v${v.version}`, version: v.version, status: "pending_review" as const, content: JSON.stringify(v.content), submittedBy: v.submittedBy, submittedAt: v.submittedAt, assignedReviewer: v.assignedReviewer };
  if (kind === "gold_case") ctx.db.insert(schema.goldCaseVersions).values({ ...base, goldCaseId: v.parentId, highlightedTurns: JSON.stringify(v.extra.highlightedTurns ?? []), evidence: JSON.stringify(v.extra.evidence) }).run();
  else ctx.db.insert(schema.playbookVersions).values({ ...base, playbookId: v.parentId, resolvedDifferences: JSON.stringify(v.extra.resolvedDifferences ?? []) }).run();
}

export interface VersionPatch {
  status?: VersionStatus;
  decidedBy?: string | null;
  decidedAt?: string | null;
  decisionNote?: string | null;
  content?: unknown;
}

export function patchVersion(ctx: AppContext, kind: Kind, id: string, p: VersionPatch) {
  const set: Record<string, unknown> = {};
  if (p.status !== undefined) set.status = p.status;
  if (p.decidedBy !== undefined) set.decidedBy = p.decidedBy;
  if (p.decidedAt !== undefined) set.decidedAt = p.decidedAt;
  if (p.decisionNote !== undefined) set.decisionNote = p.decisionNote;
  if (p.content !== undefined) set.content = JSON.stringify(p.content);
  if (kind === "gold_case") ctx.db.update(schema.goldCaseVersions).set(set).where(eq(schema.goldCaseVersions.id, id)).run();
  else ctx.db.update(schema.playbookVersions).set(set).where(eq(schema.playbookVersions.id, id)).run();
}

/** Sets the header's live version and recomputes its status by the rule in docs/gold-cases.md section 3. */
export function refreshHeader(ctx: AppContext, kind: Kind, id: string, liveVersion: number | null) {
  const vs = versionsOf(ctx, kind, id);
  const status: HeaderStatus = liveVersion != null ? "approved" : pendingOf(vs) ? "pending_review" : latestOf(vs)?.status === "returned" ? "returned" : "withdrawn";
  if (kind === "gold_case") ctx.db.update(schema.goldCases).set({ status, liveVersion }).where(eq(schema.goldCases.id, id)).run();
  else ctx.db.update(schema.playbooks).set({ status, liveVersion }).where(eq(schema.playbooks.id, id)).run();
  return status;
}

/** Stable JSON for comparing two contents (object keys sorted). */
export const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => a.localeCompare(b))) : x));

/** Audit rows for one target, oldest first. */
export const auditFor = (ctx: AppContext, target: string) => ctx.db.select().from(schema.auditEvents).where(eq(schema.auditEvents.target, target)).orderBy(asc(schema.auditEvents.at), asc(sql`rowid`)).all();
