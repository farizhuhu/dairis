import type { AuditEntry } from "@dairis/contracts";
import type { z } from "zod";
import type { AppContext } from "../context.js";
import { nameOf } from "./people.js";
import { auditFor } from "./store.js";

type Entry = z.infer<typeof AuditEntry>;

const VERBS: Record<string, string> = {
  submitted: "Submitted",
  revised: "Submitted revision",
  approved: "Approved",
  returned: "Returned",
  withdrawn: "Withdrawn",
};

/** The audit_events for one item as a plain timeline, oldest first. Summaries come from the action and ids only. */
export function historyOf(ctx: AppContext, id: string): Entry[] {
  return auditFor(ctx, id).map((a) => {
    let p: Record<string, unknown> = {};
    try {
      p = a.payload ? (JSON.parse(a.payload) as Record<string, unknown>) : {};
    } catch {
      // keep the empty payload
    }
    const [, verb] = a.action.split(".");
    const who = nameOf(ctx, a.actor);
    const version = typeof p.version === "number" ? ` version ${p.version}` : "";
    let summary: string;
    if (verb && VERBS[verb]) summary = `${VERBS[verb]}${version} · ${who}`;
    else if (a.action === "playbook.suspended") summary = `Suspended · Linked Gold Case ${String(p.goldCaseId ?? "")} was withdrawn`;
    else if (a.action === "playbook.stp_flagged") summary = `${p.candidate ? "Flagged" : "Unflagged"} step ${String(p.stepId ?? "")} as STP candidate · ${who}`;
    else if (a.action === "playbook.item_confirmed") summary = `Item confirmed in a chat · ${who}`;
    else summary = `${a.action} · ${who}`;
    return { id: a.id, at: a.at, actor: a.actor, action: a.action, summary };
  });
}
