import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { GoldQueue, GoldWriteResponse, IdentifierFindings, PlaybookContent, PlaybookDetail, PlaybookDraftResponse, PlaybookList } from "@dairis/contracts";
import { pbBody, useGoldApp } from "./gold.helpers.js";

describe("Playbooks: library, drafting and submission", () => {
  const g = useGoldApp();

  it("lists and shows the seeded playbook, with automation never authorised", async () => {
    const { chiew } = await g.people();
    const list = PlaybookList.parse((await chiew.get("/v1/playbooks")).json());
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ id: "PB-2001", status: "approved", suspended: false, goldCaseIds: ["GC-1001", "GC-1002"], stepCount: 4, stpCandidateCount: 1, liveVersion: 1, approvedBy: "Daniel T." });
    const d = PlaybookDetail.parse((await chiew.get("/v1/playbooks/PB-2001")).json());
    expect(d.automationAuthorised).toBe(false);
    expect(d.linkedGoldCases.map((c) => [c.id, c.sourceType, c.status])).toEqual([["GC-1001", "resolved_case", "approved"], ["GC-1002", "authored_example", "approved"]]);
    expect(d.live!.resolvedDifferences).toHaveLength(1);
    expect(d.history.map((h) => h.summary)).toEqual(["Submitted version 1 · Aisyah R.", "Approved version 1 · Daniel T."]);
    expect((await chiew.get("/v1/playbooks/PB-9999")).statusCode).toBe(404);
    expect(PlaybookList.parse((await chiew.get("/v1/playbooks?q=roaming&status=approved")).json()).total).toBe(1);
    expect(PlaybookList.parse((await chiew.get("/v1/playbooks?categoryId=broadband")).json()).total).toBe(0);
  });

  it("drafts from the YAML fixture for a matching Gold Case set (order ignored), metered and audited", async () => {
    const { aisyah } = await g.people();
    const usageBefore = g.app.ctx.db.select().from(schema.aiUsage).all().length;
    const r = PlaybookDraftResponse.parse((await aisyah.post("/v1/playbooks/draft", { categoryId: "broadband", scenarioId: "intermittent-connection", goldCaseIds: ["GC-1004", "GC-1003"] })).json());
    expect(r).toMatchObject({ confidence: 0.86, model: "mock-airis-1" });
    expect(r.differences).toHaveLength(1);
    expect(r.differences[0]).toMatchObject({ topic: "What to do after the line test", stepId: "s2" });
    expect(r.draft.goldCaseIds).toEqual(["GC-1004", "GC-1003"]);
    const decision = r.draft.steps.find((s) => s.id === "s2")!;
    expect(decision.kind).toBe("decision");
    expect(decision.branches.map((b) => b.when)).toEqual(["", ""]);
    const usage = g.app.ctx.db.select().from(schema.aiUsage).all().filter((u) => u.task === "playbook_draft");
    expect(usage).toHaveLength(1);
    expect(g.app.ctx.db.select().from(schema.aiUsage).all().length).toBe(usageBefore + 1);
    const audit = g.audits("playbook.drafted");
    expect(audit).toHaveLength(1);
    expect(audit[0].id).toBe(r.auditId);
    expect(JSON.parse(audit[0].payload!)).toMatchObject({ goldCaseIds: ["GC-1004", "GC-1003"], differences: 1 });
  });

  it("builds the fallback for any other set: confidence 0.6, no differences, steps from the cases' handling lines", async () => {
    const { daniel } = await g.people();
    const r = PlaybookDraftResponse.parse((await daniel.post("/v1/playbooks/draft", { categoryId: "roaming", scenarioId: "roaming-activation", goldCaseIds: ["GC-1001", "GC-1002"] })).json());
    expect(r.confidence).toBe(0.6);
    expect(r.differences).toEqual([]);
    expect(r.draft.title).toBe("Roaming Activation Before Travel");
    expect(r.draft.appliesWhen).toBe(g.app.ctx.scenarios.gold.goldCases[0].versions[0].appliesWhen);
    expect(r.draft.verify).toEqual([{ id: "v1", text: "Identity verified with the three approved checks", signal: { kind: "identity_verified" } }]);
    expect(r.draft.steps.length).toBeGreaterThan(5);
    expect(r.draft.steps.length).toBeLessThanOrEqual(10);
    expect(r.draft.steps.every((s) => s.kind === "step" && s.branches.length === 0 && s.signal.kind === "agent_confirms")).toBe(true);
    expect(new Set(r.draft.steps.map((s) => s.text)).size).toBe(r.draft.steps.length);
    expect(r.draft.steps[0].text).toBe("Verify identity with the three approved checks before discussing the account.");
    expect(r.draft.escalateWhen).toMatch(/^Escalate to a team lead/);
    expect(r.draft.closeWhen).toMatch(/^Close as Resolved once the customer confirms/);
  });

  it("checks the Gold Cases before drafting, and needs review permission", async () => {
    const { chiew, aisyah } = await g.people();
    expect((await chiew.post("/v1/playbooks/draft", { categoryId: "broadband", scenarioId: "intermittent-connection", goldCaseIds: ["GC-1003"] })).statusCode).toBe(403);
    const notApproved = await aisyah.post("/v1/playbooks/draft", { categoryId: "plans", scenarioId: "plan-information", goldCaseIds: ["GC-1007"] });
    expect([notApproved.statusCode, notApproved.json()]).toEqual([409, { error: "GC-1007 is not approved" }]);
    expect((await aisyah.post("/v1/playbooks/draft", { categoryId: "broadband", scenarioId: "intermittent-connection", goldCaseIds: ["GC-1001"] })).statusCode).toBe(409);
    expect((await aisyah.post("/v1/playbooks/draft", { categoryId: "broadband", scenarioId: "intermittent-connection", goldCaseIds: ["GC-9999"] })).statusCode).toBe(404);
    expect(g.audits("playbook.drafted")).toHaveLength(0);
  });

  it("submits a playbook to the other reviewer and stores the resolved differences it was sent", async () => {
    const { aisyah } = await g.people();
    const diff = [{ id: "d1", topic: "Act on the line test result", stepId: "s2", options: [{ goldCaseId: "GC-1003", sourceType: "resolved_case", action: "Reset the line remotely" }, { goldCaseId: "GC-1004", sourceType: "authored_example", action: "Book a technician" }] }];
    const w = GoldWriteResponse.parse((await aisyah.post("/v1/playbooks", pbBody({ resolvedDifferences: diff }))).json());
    expect(w).toMatchObject({ id: "PB-2002", kind: "playbook", status: "pending_review", version: 1, assignedReviewer: "Daniel T." });
    const d = PlaybookDetail.parse((await aisyah.get("/v1/playbooks/PB-2002")).json());
    expect(d.pending!.resolvedDifferences).toEqual([{ id: "d1", topic: "Act on the line test result", stepId: "s2", options: [{ goldCaseId: "GC-1003", sourceType: "resolved_case", action: "Reset the line remotely" }, { goldCaseId: "GC-1004", sourceType: "authored_example", action: "Book a technician" }] }]);
    expect(g.audits("playbook.submitted").map((a) => a.target)).toContain("PB-2002");
  });

  it("rejects an empty when (400), an unapproved or other-category Gold Case (409) and identifiers (422)", async () => {
    const { aisyah } = await g.people();
    const draftLike = pbBody({ steps: pbBody().steps.map((s, i) => (i === 1 ? { ...s, branches: s.branches.map((b) => ({ ...b, when: "" })) } : s)) });
    const empty = await aisyah.post("/v1/playbooks", draftLike);
    expect(empty.statusCode).toBe(400);
    expect(empty.json().error).toContain("Say when this path applies");
    expect(PlaybookContent.safeParse(draftLike).success).toBe(false);
    const withdrawn = await aisyah.post("/v1/playbooks", pbBody({ categoryId: "plans", scenarioId: "plan-information", goldCaseIds: ["GC-1007"], steps: [pbBody().steps[0]] }));
    expect([withdrawn.statusCode, withdrawn.json()]).toEqual([409, { error: "GC-1007 is not approved" }]);
    const wrongCategory = await aisyah.post("/v1/playbooks", pbBody({ goldCaseIds: ["GC-1003", "GC-1001"] }));
    expect(wrongCategory.statusCode).toBe(409);
    const uncited = await aisyah.post("/v1/playbooks", pbBody({ goldCaseIds: ["GC-1003"] }));
    expect(uncited.statusCode).toBe(400);
    const pii = await aisyah.post("/v1/playbooks", pbBody({ escalateWhen: "Escalate when the customer Nadia says it again and again." }));
    expect(pii.statusCode).toBe(422);
    expect(IdentifierFindings.parse(pii.json()).findings).toEqual([{ field: "escalateWhen", kind: "customer_name", match: "N···a" }]);
    expect(g.audits("gold_case.identifiers_blocked")).toHaveLength(1);
    expect((await aisyah.post("/v1/playbooks", pbBody({ scenarioId: "area-outage", categoryId: "roaming" }))).statusCode).toBe(400);
  });

  it("needs review permission and the two-person rule for decisions", async () => {
    const { chiew, aisyah, daniel } = await g.people();
    expect((await chiew.post("/v1/playbooks", pbBody())).statusCode).toBe(403);
    await aisyah.post("/v1/playbooks", pbBody());
    const own = await aisyah.post("/v1/playbooks/PB-2002/decision", { decision: "approve" });
    expect([own.statusCode, own.json().error]).toEqual([403, "You submitted this. A different authorised reviewer must approve it."]);
    const ok = GoldWriteResponse.parse((await daniel.post("/v1/playbooks/PB-2002/decision", { decision: "approve", note: "Both paths cite their case." })).json());
    expect(ok).toMatchObject({ kind: "playbook", status: "approved", version: 1 });
    expect(g.events.filter((e) => e.type === "guidance.updated")).toEqual([{ type: "guidance.updated", kind: "playbook", id: "PB-2002", reason: "approved" }]);
    expect(g.audits("playbook.approved").map((a) => a.target)).toContain("PB-2002");
  });

  it("queues playbooks beside Gold Cases", async () => {
    const { aisyah, daniel } = await g.people();
    await aisyah.post("/v1/playbooks", pbBody());
    const q = GoldQueue.parse((await daniel.get("/v1/gold-cases/queue")).json());
    expect(q.items.map((i) => [i.kind, i.id, i.assignedToMe])).toEqual([["gold_case", "GC-1005", false], ["playbook", "PB-2002", true]]);
    expect(q.items[1]).toMatchObject({ sourceType: null, categoryLabel: "Broadband", scenarioLabel: "Intermittent Connection", submittedBy: "Aisyah R.", assignedReviewer: "Daniel T." });
  });
});

describe("Playbooks: revisions, STP flag, withdrawal and suspension", () => {
  const g = useGoldApp();
  const live = async (who: { get: (u: string) => Promise<{ json: () => any }> }) => PlaybookDetail.parse((await who.get("/v1/playbooks/PB-2001")).json()).live!.content;

  it("treats any change except the STP fields as material, and an STP-only revision as no change", async () => {
    const { aisyah, daniel } = await g.people();
    const c = await live(aisyah);
    expect((await aisyah.post("/v1/playbooks/PB-2001/revisions", c)).json().error).toBe("Nothing changed");
    const stpOnly = { ...c, steps: c.steps.map((s) => (s.id === "s2" ? { ...s, stpCandidate: true, stpNote: "Looks automatable" } : s)) };
    const r = await aisyah.post("/v1/playbooks/PB-2001/revisions", stpOnly);
    expect([r.statusCode, r.json().error]).toEqual([409, "No material change. Use the STP flag instead."]);
    const material = { ...c, closeWhen: "Close as Resolved once the add-on is scheduled and the start date is confirmed." };
    const ok = GoldWriteResponse.parse((await aisyah.post("/v1/playbooks/PB-2001/revisions", material)).json());
    expect(ok).toMatchObject({ status: "approved", version: 2, assignedReviewer: "Daniel T." });
    expect((await aisyah.post("/v1/playbooks/PB-2001/revisions", { ...material, title: "Roaming Activation Before Travel Again" })).json().error).toBe("A revision is already waiting for review");
    const d = PlaybookDetail.parse((await aisyah.get("/v1/playbooks/PB-2001")).json());
    expect(d).toMatchObject({ revisionPending: true, liveVersion: 1, latestVersion: 2, suspended: false });
    // the old version stays live until the revision is approved
    expect(d.live!.content.closeWhen).toMatch(/^Close as Resolved once the add-on is scheduled and the customer/);
    await daniel.post("/v1/playbooks/PB-2001/decision", { decision: "approve" });
    const after = PlaybookDetail.parse((await aisyah.get("/v1/playbooks/PB-2001")).json());
    expect(after.versions.map((v) => `${v.version}:${v.status}`)).toEqual(["1:superseded", "2:approved"]);
    expect(after.live!.content.closeWhen).toBe(material.closeWhen);
  });

  it("flags a step in place on the live and the pending version, without fresh approval", async () => {
    const { aisyah, daniel, chiew } = await g.people();
    const c = await live(aisyah);
    await aisyah.post("/v1/playbooks/PB-2001/revisions", { ...c, closeWhen: "Close as Resolved once the add-on is scheduled and the start date is confirmed." });
    g.events.length = 0;
    const r = await daniel.post("/v1/playbooks/PB-2001/stp", { stepId: "s1", candidate: true, note: "Decision is deterministic from trip length." });
    expect(GoldWriteResponse.parse(r.json())).toMatchObject({ id: "PB-2001", kind: "playbook", version: 1, status: "approved" });
    const d = PlaybookDetail.parse((await daniel.get("/v1/playbooks/PB-2001")).json());
    for (const v of [d.live!, d.pending!]) expect(v.content.steps.find((s) => s.id === "s1")).toMatchObject({ stpCandidate: true, stpNote: "Decision is deterministic from trip length." });
    expect(d.stpCandidateCount).toBe(2);
    expect(d.automationAuthorised).toBe(false);
    expect(g.events).toContainEqual({ type: "guidance.updated", kind: "playbook", id: "PB-2001", reason: "stp_flagged" });
    expect(g.audits("playbook.stp_flagged")).toHaveLength(1);
    expect(JSON.parse(g.audits("playbook.stp_flagged")[0].payload!)).toMatchObject({ stepId: "s1", candidate: true });
    await daniel.post("/v1/playbooks/PB-2001/stp", { stepId: "s1", candidate: false, note: null });
    expect(PlaybookDetail.parse((await daniel.get("/v1/playbooks/PB-2001")).json()).live!.content.steps[0]).toMatchObject({ stpCandidate: false, stpNote: null });
    expect((await daniel.post("/v1/playbooks/PB-2001/stp", { stepId: "s9", candidate: true, note: null })).statusCode).toBe(404);
    expect((await chiew.post("/v1/playbooks/PB-2001/stp", { stepId: "s1", candidate: true, note: null })).statusCode).toBe(403);
  });

  it("suspends the playbook when a linked Gold Case is withdrawn, audits each, and tells open sessions", async () => {
    const { chiew, daniel } = await g.people();
    g.events.length = 0;
    const r = await daniel.post("/v1/gold-cases/GC-1002/withdraw", { reason: "Prices changed, so this example is out of date." });
    expect(r.statusCode).toBe(200);
    const d = PlaybookDetail.parse((await chiew.get("/v1/playbooks/PB-2001")).json());
    expect(d).toMatchObject({ status: "approved", suspended: true, suspendedReason: "Linked Gold Case GC-1002 was withdrawn" });
    expect(g.events.filter((e) => e.type === "guidance.updated")).toEqual([
      { type: "guidance.updated", kind: "gold_case", id: "GC-1002", reason: "withdrawn" },
      { type: "guidance.updated", kind: "playbook", id: "PB-2001", reason: "suspended" },
    ]);
    const suspended = g.audits("playbook.suspended");
    expect(suspended.map((a) => [a.target, a.actor])).toEqual([["PB-2001", "daniel"]]);
    expect(JSON.parse(suspended[0].payload!)).toEqual({ goldCaseId: "GC-1002", version: 1 });
    expect(d.history.at(-1)!.summary).toBe("Suspended · Linked Gold Case GC-1002 was withdrawn");
    expect(PlaybookList.parse((await chiew.get("/v1/playbooks")).json()).items[0].suspended).toBe(true);
  });

  it("lifts the suspension when a revision that no longer cites the withdrawn case is approved", async () => {
    const { aisyah, daniel } = await g.people();
    await daniel.post("/v1/gold-cases/GC-1002/withdraw", { reason: "Prices changed, so this example is out of date." });
    const c = await live(aisyah);
    const revised = {
      ...c,
      goldCaseIds: ["GC-1001"],
      steps: c.steps.map((s) => (s.id === "s1" ? { ...s, kind: "step" as const, text: "Offer Asia Roam 7D, RM 38 for 7 days with 5 GB of data", branches: [] } : s)),
    };
    expect((await aisyah.post("/v1/playbooks/PB-2001/revisions", { ...revised, goldCaseIds: ["GC-1002"] })).statusCode).toBe(409);
    const w = GoldWriteResponse.parse((await aisyah.post("/v1/playbooks/PB-2001/revisions", revised)).json());
    expect(w.version).toBe(2);
    expect(PlaybookDetail.parse((await aisyah.get("/v1/playbooks/PB-2001")).json()).suspended).toBe(true);
    await daniel.post("/v1/playbooks/PB-2001/decision", { decision: "approve" });
    expect(PlaybookDetail.parse((await aisyah.get("/v1/playbooks/PB-2001")).json())).toMatchObject({ suspended: false, suspendedReason: null, goldCaseIds: ["GC-1001"] });
  });

  it("withdraws a playbook with a reason and only when approved", async () => {
    const { chiew, aisyah } = await g.people();
    expect((await chiew.post("/v1/playbooks/PB-2001/withdraw", { reason: "Not allowed without review permission." })).statusCode).toBe(403);
    const r = GoldWriteResponse.parse((await aisyah.post("/v1/playbooks/PB-2001/withdraw", { reason: "Roaming prices are being reworked." })).json());
    expect(r).toMatchObject({ kind: "playbook", status: "withdrawn" });
    expect((await aisyah.post("/v1/playbooks/PB-2001/withdraw", { reason: "Withdrawing a second time here." })).statusCode).toBe(409);
    expect(g.audits("playbook.withdrawn").map((a) => a.target)).toEqual(["PB-2001"]);
    expect(g.app.ctx.db.select().from(schema.playbooks).where(eq(schema.playbooks.id, "PB-2001")).get()).toMatchObject({ status: "withdrawn", liveVersion: null });
  });
});
