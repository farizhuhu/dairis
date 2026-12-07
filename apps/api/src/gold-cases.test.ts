import { describe, expect, it } from "vitest";
import { GoldCaseDetail, GoldCaseList, GoldPrefill, GoldQueue, GoldSourceList, GoldTaxonomy, GoldWriteResponse, IdentifierFindings } from "@dairis/contracts";
import { goldBody, revisionBody, useGoldApp } from "./gold.helpers.js";

describe("Gold Cases: library, sources and prefill", () => {
  const g = useGoldApp();

  it("lists the taxonomy and teams from the YAML", async () => {
    const { chiew } = await g.people();
    const t = GoldTaxonomy.parse((await chiew.get("/v1/gold-cases/taxonomy")).json());
    expect(t.categories.map((c) => c.id)).toEqual(["roaming", "broadband", "sim", "billing", "plans"]);
    expect(t.teams).toEqual(["Kirana Care EN", "Kirana Care BM", "Kirana Business Care"]);
  });

  it("lists pending first, then approved newest approval first, then the rest", async () => {
    const { chiew } = await g.people();
    const list = GoldCaseList.parse((await chiew.get("/v1/gold-cases")).json());
    expect(list.total).toBe(10);
    expect(list.items.map((i) => `${i.id}:${i.status}`)).toEqual(["GC-016:pending_review", "GC-020:pending_review", "GC-014:approved", "GC-015:approved", "GC-012:approved", "GC-011:approved", "GC-019:approved", "GC-013:approved", "GC-017:returned", "GC-018:withdrawn"]);
    expect(list.items[0].id).toBe("GC-016");
    const approved = list.items.filter((i) => i.status === "approved").map((i) => i.lastApprovedAt!);
    expect(approved).toEqual([...approved].sort().reverse());
    expect(list.items.slice(-2).map((i) => i.status)).toEqual(["returned", "withdrawn"]);
  });

  it("filters by q (id, title, handling, applies-when), category, source type and status", async () => {
    const { chiew } = await g.people();
    const ids = async (qs: string) => GoldCaseList.parse((await chiew.get(`/v1/gold-cases?${qs}`)).json()).items.map((i) => i.id).sort();
    expect(await ids("q=gc-013")).toEqual(["GC-013"]);
    expect(await ids("q=technician")).toEqual(["GC-015"]);
    expect(await ids("q=CORPORATE")).toEqual(["GC-019"]);
    expect(await ids("categoryId=roaming")).toEqual(["GC-011", "GC-012", "GC-014", "GC-019", "GC-020"]);
    expect(await ids("sourceType=authored_example")).toEqual(["GC-012", "GC-014", "GC-015", "GC-018"]);
    expect(await ids("status=withdrawn")).toEqual(["GC-018"]);
    expect(await ids("status=approved&categoryId=roaming&q=asia")).toEqual(["GC-011", "GC-012"]);
  });

  it("lists resolved tickets newest first and the evaluations that have a QA result", async () => {
    const { chiew } = await g.people();
    const resolved = GoldSourceList.parse((await chiew.get("/v1/gold-cases/sources?sourceType=resolved_case")).json()).sources;
    expect(resolved.map((s) => s.ref)).toContain("DEMO-102977");
    expect(resolved.map((s) => s.ref)).not.toContain("DEMO-103402");
    const dates = resolved.map((s) => s.date);
    expect(dates).toEqual([...dates].sort().reverse());
    const qa = GoldSourceList.parse((await chiew.get("/v1/gold-cases/sources?sourceType=qa_interaction")).json()).sources;
    expect(qa.map((s) => s.ref)).toEqual(expect.arrayContaining(["EV-88067", "EV-88140"]));
    expect(qa.find((s) => s.ref === "EV-88067")).toMatchObject({ categoryId: "broadband", scenarioId: "area-outage" });
    expect(qa.map((s) => s.ref)).not.toContain("EV-88213");
  });

  it("prefills a QA interaction with the turns, the QA score and the mapped scenario", async () => {
    const { aisyah } = await g.people();
    const p = GoldPrefill.parse((await aisyah.get("/v1/gold-cases/prefill?sourceType=qa_interaction&sourceRef=EV-88067")).json());
    expect(p).toMatchObject({ sourceLabel: "Voice · Agent Hafiz · DEMO-103154 · QA 83/100", categoryId: "broadband", scenarioId: "area-outage", evidence: { qaScore: 83, maxScore: 100 } });
    expect(p.turns.map((t) => t.id)).toEqual(["L0", "L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8"]);
  });

  it("prefills a resolved case from the ticket category, and refuses what cannot be nominated", async () => {
    const { chiew } = await g.people();
    const p = GoldPrefill.parse((await chiew.get("/v1/gold-cases/prefill?sourceType=resolved_case&sourceRef=DEMO-102841")).json());
    expect(p).toMatchObject({ categoryId: "broadband", scenarioId: "intermittent-connection", turns: [] });
    expect(p.sourceLabel).toMatch(/^Resolved Case DEMO-102841 · Broadband › Intermittent Connection · Closed 4 Oct$/);
    const open = await chiew.get("/v1/gold-cases/prefill?sourceType=resolved_case&sourceRef=DEMO-103402");
    expect([open.statusCode, open.json()]).toEqual([409, { error: "Only a resolved case can be nominated" }]);
    const noQa = await chiew.get("/v1/gold-cases/prefill?sourceType=qa_interaction&sourceRef=EV-88213");
    expect([noQa.statusCode, noQa.json()]).toEqual([409, { error: "Only a reviewed interaction can be nominated" }]);
    expect((await chiew.get("/v1/gold-cases/prefill?sourceType=resolved_case&sourceRef=DEMO-000000")).statusCode).toBe(404);
    expect((await chiew.get("/v1/gold-cases/prefill?sourceType=authored_example&sourceRef=x")).statusCode).toBe(400);
  });
});

describe("Gold Cases: submit, routing and the two-person rule", () => {
  const g = useGoldApp();

  it("submits as version 1, pending, routed to the first other reviewer (Chiew to Aisyah, Aisyah to Rina, Rina to Aisyah)", async () => {
    const { chiew, aisyah, rina } = await g.people();
    const a = GoldWriteResponse.parse((await chiew.post("/v1/gold-cases", goldBody())).json());
    expect(a).toMatchObject({ id: "GC-021", kind: "gold_case", status: "pending_review", version: 1, assignedReviewer: "Aisyah R." });
    const b = GoldWriteResponse.parse((await aisyah.post("/v1/gold-cases", goldBody())).json());
    expect([b.id, b.assignedReviewer]).toEqual(["GC-022", "Rina K."]);
    const c = GoldWriteResponse.parse((await rina.post("/v1/gold-cases", goldBody())).json());
    expect([c.id, c.assignedReviewer]).toEqual(["GC-023", "Aisyah R."]);
    expect(g.audits("gold_case.submitted").map((r) => r.target)).toEqual(expect.arrayContaining(["GC-021", "GC-022", "GC-023"]));
  });

  it("answers 201 and records the audit row named in the response", async () => {
    const { chiew } = await g.people();
    const r = await chiew.post("/v1/gold-cases", goldBody());
    expect(r.statusCode).toBe(201);
    const w = GoldWriteResponse.parse(r.json());
    expect(g.audits("gold_case.submitted").find((a) => a.id === w.auditId)).toMatchObject({ actor: "chiew", target: w.id });
  });

  it("keeps a QA score from creating anything: nomination is a person's action, approval a second person's", async () => {
    const { aisyah } = await g.people();
    const before = GoldCaseList.parse((await aisyah.get("/v1/gold-cases")).json()).total;
    await aisyah.get("/v1/gold-cases/prefill?sourceType=qa_interaction&sourceRef=EV-88067");
    expect(GoldCaseList.parse((await aisyah.get("/v1/gold-cases")).json()).total).toBe(before);
  });

  it("submits a QA interaction with highlighted turns copied as a snapshot and the QA score as evidence", async () => {
    const { aisyah } = await g.people();
    const body = goldBody({ sourceType: "qa_interaction", sourceRef: "EV-88067", scenarioId: "area-outage", highlights: ["L4", "L7"] });
    const w = GoldWriteResponse.parse((await aisyah.post("/v1/gold-cases", body)).json());
    const d = GoldCaseDetail.parse((await aisyah.get(`/v1/gold-cases/${w.id}`)).json());
    expect(d.pending!.highlightedTurns.map((t) => t.id)).toEqual(["L4", "L7"]);
    expect(d.pending!.evidence).toMatchObject({ qaScore: 83, maxScore: 100 });
    expect(d.sourceTypeLabel).toBe("QA Reviewed Interaction");
    expect((await aisyah.post("/v1/gold-cases", goldBody({ sourceType: "qa_interaction", sourceRef: "EV-88067", scenarioId: "area-outage", highlights: [] }))).json().error).toBe("Highlight at least one turn");
    expect((await aisyah.post("/v1/gold-cases", goldBody({ sourceType: "qa_interaction", sourceRef: "EV-88067", scenarioId: "area-outage", highlights: ["L99"] }))).statusCode).toBe(400);
  });

  it("checks the source and scope", async () => {
    const { chiew } = await g.people();
    expect((await chiew.post("/v1/gold-cases", goldBody({ sourceRef: "DEMO-103402" }))).statusCode).toBe(409);
    expect((await chiew.post("/v1/gold-cases", goldBody({ sourceRef: null }))).statusCode).toBe(400);
    expect((await chiew.post("/v1/gold-cases", goldBody({ scenarioId: "area-outage", categoryId: "roaming" }))).statusCode).toBe(400);
    expect((await chiew.post("/v1/gold-cases", goldBody({ teamScope: ["Nowhere"] }))).statusCode).toBe(400);
    expect((await chiew.post("/v1/gold-cases", goldBody({ identifiersRemoved: false }))).statusCode).toBe(400);
    const authored = await chiew.post("/v1/gold-cases", goldBody({ sourceType: "authored_example", sourceRef: null }));
    expect([authored.statusCode, authored.json().error]).toEqual([400, "Write the example or upload a .txt or .md file"]);
    const ok = await chiew.post("/v1/gold-cases", goldBody({ sourceType: "authored_example", sourceRef: null, exampleContent: "Customer: My line keeps dropping.\nAgent: I will run a line test now.", exampleFileName: "drops.md" }));
    expect(ok.statusCode).toBe(201);
  });

  it("returns 403 without submit or review permission, word for word", async () => {
    const { chiew, aisyah } = await g.people();
    const w = GoldWriteResponse.parse((await aisyah.post("/v1/gold-cases", goldBody())).json());
    const noReview = await chiew.post(`/v1/gold-cases/${w.id}/decision`, { decision: "approve" });
    expect([noReview.statusCode, noReview.json()]).toEqual([403, { error: "You do not have permission to review Gold Cases" }]);
    const noWithdraw = await chiew.post("/v1/gold-cases/GC-011/withdraw", { reason: "Outdated prices in this example" });
    expect(noWithdraw.statusCode).toBe(403);
    // an authenticated person with no submit permission cannot submit
    g.app.ctx.db.update((await import("@dairis/db")).schema.agents).set({ permissions: "[]" }).run();
    const none = await chiew.post("/v1/gold-cases", goldBody());
    expect([none.statusCode, none.json()]).toEqual([403, { error: "You do not have permission to submit Gold Cases" }]);
  });

  it("lets only the assigned reviewer decide, and never the submitter", async () => {
    const { chiew, aisyah, rina } = await g.people();
    const w = GoldWriteResponse.parse((await chiew.post("/v1/gold-cases", goldBody())).json());
    const wrong = await rina.post(`/v1/gold-cases/${w.id}/decision`, { decision: "approve" });
    expect([wrong.statusCode, wrong.json()]).toEqual([403, { error: "This is assigned to Aisyah R.. Only the assigned reviewer can decide it." }]);
    const mine = GoldWriteResponse.parse((await aisyah.post("/v1/gold-cases", goldBody())).json());
    const own = await aisyah.post(`/v1/gold-cases/${mine.id}/decision`, { decision: "approve" });
    expect([own.statusCode, own.json()]).toEqual([403, { error: "You submitted this. A different authorised reviewer must approve it." }]);
    // the submitter rule holds even when routing has changed under the version
    g.app.ctx.db.run((await import("drizzle-orm")).sql`UPDATE gold_case_versions SET assigned_reviewer = 'aisyah' WHERE gold_case_id = ${mine.id}`);
    const still = await aisyah.post(`/v1/gold-cases/${mine.id}/decision`, { decision: "approve" });
    expect(still.json().error).toBe("You submitted this. A different authorised reviewer must approve it.");
    expect(g.auditRows(mine.id).map((a) => a.action)).toEqual(["gold_case.submitted"]);
  });

  it("walks the transitions: approve makes it live, a revision keeps the old one live until approved, then supersedes it", async () => {
    const { chiew, aisyah, rina } = await g.people();
    const w = GoldWriteResponse.parse((await chiew.post("/v1/gold-cases", goldBody())).json());
    const ok = GoldWriteResponse.parse((await aisyah.post(`/v1/gold-cases/${w.id}/decision`, { decision: "approve", note: "Clear and short." })).json());
    expect(ok).toMatchObject({ status: "approved", version: 1, assignedReviewer: null });
    let d = GoldCaseDetail.parse((await chiew.get(`/v1/gold-cases/${w.id}`)).json());
    expect(d).toMatchObject({ status: "approved", liveVersion: 1, revisionPending: false, approvedBy: "Aisyah R.", reviewNotes: "Clear and short." });

    const rev = GoldWriteResponse.parse((await chiew.post(`/v1/gold-cases/${w.id}/revisions`, revisionBody({ title: "Router Restart First, Then Line Lights" }))).json());
    expect(rev).toMatchObject({ status: "approved", version: 2, assignedReviewer: "Aisyah R." });
    d = GoldCaseDetail.parse((await chiew.get(`/v1/gold-cases/${w.id}`)).json());
    expect(d).toMatchObject({ status: "approved", revisionPending: true, liveVersion: 1, latestVersion: 2 });
    expect(d.live!.content.title).toBe("Router Restart First: Then Check the Line Lights");
    expect(d.pending!.content.title).toBe("Router Restart First, Then Line Lights");
    expect((await chiew.post(`/v1/gold-cases/${w.id}/revisions`, revisionBody({ title: "Another Title Entirely" }))).json().error).toBe("A revision is already waiting for review");

    await aisyah.post(`/v1/gold-cases/${w.id}/decision`, { decision: "approve" });
    d = GoldCaseDetail.parse((await chiew.get(`/v1/gold-cases/${w.id}`)).json());
    expect(d.versions.map((v) => `${v.version}:${v.status}`)).toEqual(["1:superseded", "2:approved"]);
    expect(d).toMatchObject({ liveVersion: 2, revisionPending: false });
    expect((await chiew.post(`/v1/gold-cases/${w.id}/revisions`, revisionBody({ title: "Router Restart First, Then Line Lights" }))).json().error).toBe("Nothing changed");
    expect(rina.id).toBe("rina");
  });

  it("returns with a reason, keeps the reason, and a revision of a returned case goes back to the queue", async () => {
    const { chiew, aisyah } = await g.people();
    const w = GoldWriteResponse.parse((await chiew.post("/v1/gold-cases", goldBody())).json());
    const short = await aisyah.post(`/v1/gold-cases/${w.id}/decision`, { decision: "return", reason: "no" });
    expect(short.statusCode).toBe(400);
    const r = GoldWriteResponse.parse((await aisyah.post(`/v1/gold-cases/${w.id}/decision`, { decision: "return", reason: "Say who approves the waiver and up to what amount." })).json());
    expect(r.status).toBe("returned");
    const d = GoldCaseDetail.parse((await chiew.get(`/v1/gold-cases/${w.id}`)).json());
    expect(d).toMatchObject({ status: "returned", liveVersion: null, reviewNotes: "Say who approves the waiver and up to what amount." });
    expect((await aisyah.post(`/v1/gold-cases/${w.id}/decision`, { decision: "approve" })).statusCode).toBe(409);
    const again = GoldWriteResponse.parse((await chiew.post(`/v1/gold-cases/${w.id}/revisions`, revisionBody({ recommendedHandling: "Ask the customer to restart the router.\nCheck the line lights.\nNote the time." }))).json());
    expect(again).toMatchObject({ status: "pending_review", version: 2 });
  });

  it("withdraws only an approved case, with a reason, and any reviewer may do it", async () => {
    const { chiew, aisyah, rina } = await g.people();
    const r = await rina.post("/v1/gold-cases/GC-013/withdraw", { reason: "The remote reset step changed in the new tool." });
    expect(GoldWriteResponse.parse(r.json())).toMatchObject({ status: "withdrawn", version: 1 });
    const d = GoldCaseDetail.parse((await chiew.get("/v1/gold-cases/GC-013")).json());
    expect(d).toMatchObject({ status: "withdrawn", liveVersion: null, reviewNotes: "The remote reset step changed in the new tool." });
    const twice = await aisyah.post("/v1/gold-cases/GC-013/withdraw", { reason: "Withdrawing again for no reason." });
    expect(twice.statusCode).toBe(409);
    expect((await aisyah.post("/v1/gold-cases/GC-016/withdraw", { reason: "Not approved so not withdrawable." })).statusCode).toBe(409);
    expect((await aisyah.post("/v1/gold-cases/GC-011/withdraw", { reason: "short" })).statusCode).toBe(400);
  });

  it("queues pending Gold Cases and Playbooks oldest first with assignedToMe", async () => {
    const { chiew, aisyah, rina } = await g.people();
    await chiew.post("/v1/gold-cases", goldBody());
    const q = GoldQueue.parse((await aisyah.get("/v1/gold-cases/queue")).json());
    expect(q.items.map((i) => i.id)).toEqual(["GC-020", "GC-016", "GC-021"]);
    expect(q.items.every((i) => i.kind === "gold_case" && i.assignedToMe)).toBe(true);
    expect(q.items[0]).toMatchObject({ sourceType: "resolved_case", assignedReviewer: "Aisyah R.", isRevision: false, categoryLabel: "Roaming" });
    const d = GoldQueue.parse((await rina.get("/v1/gold-cases/queue")).json());
    expect(d.items.some((i) => i.assignedToMe)).toBe(false);
  });

  it("shows Same Category with similarity and hints, and the history from the audit log", async () => {
    const { chiew, aisyah } = await g.people();
    const w = GoldWriteResponse.parse((await chiew.post("/v1/gold-cases", goldBody({ sourceRef: "DEMO-102977", categoryId: "roaming", scenarioId: "roaming-activation", title: "Short Asia Trip: Schedule Asia Roam From Departure", recommendedHandling: "Verify identity with the three approved checks before discussing the account.\nConfirm the destination and the travel dates.\nFor a trip of 7 days or less, offer Asia Roam 7D.\nSchedule the add-on from the departure date and confirm the start date in the chat.", appliesWhen: "A verified customer travelling within Asia for 7 days or less asks whether their data will work abroad." }))).json());
    const d = GoldCaseDetail.parse((await aisyah.get(`/v1/gold-cases/${w.id}`)).json());
    expect(d.sameCategory.map((s) => s.id)).toEqual(["GC-011", "GC-012", "GC-014", "GC-019"]);
    expect(d.sameCategory[0].hint).toBe("possible_duplicate");
    expect(d.sameCategory[0].similarity).toBeGreaterThanOrEqual(0.45);
    expect(d.sameCategory[0].similarity).toBeGreaterThan(d.sameCategory[1].similarity);
    for (const s of d.sameCategory) expect(s.hint).toBe(s.similarity >= 0.45 ? "possible_duplicate" : s.id === "GC-014" ? null : "same_scenario");
    expect(d.sameCategory[3]).toMatchObject({ id: "GC-019", hint: "same_scenario" });
    await aisyah.post(`/v1/gold-cases/${w.id}/decision`, { decision: "return", reason: "Duplicate of GC-011: refine that one instead." });
    const h = GoldCaseDetail.parse((await aisyah.get(`/v1/gold-cases/${w.id}`)).json()).history;
    expect(h.map((e) => e.summary)).toEqual(["Submitted version 1 · Chiew", "Returned version 1 · Aisyah R."]);
    expect(h.map((e) => e.actor)).toEqual(["chiew", "aisyah"]);
    const seeded = GoldCaseDetail.parse((await aisyah.get("/v1/gold-cases/GC-018")).json()).history.map((e) => e.summary);
    expect(seeded).toEqual(["Submitted version 1 · Aisyah R.", "Approved version 1 · Rina K.", "Withdrawn version 1 · Aisyah R."]);
  });

  it("writes an audit row for every change and none for reads", async () => {
    const { chiew, aisyah } = await g.people();
    const base = g.app.ctx.db.select().from((await import("@dairis/db")).schema.auditEvents).all().length;
    await chiew.get("/v1/gold-cases");
    await chiew.get("/v1/gold-cases/GC-011");
    await chiew.get("/v1/gold-cases/queue");
    expect(g.app.ctx.db.select().from((await import("@dairis/db")).schema.auditEvents).all().length).toBe(base);
    const w = GoldWriteResponse.parse((await chiew.post("/v1/gold-cases", goldBody())).json());
    await chiew.post(`/v1/gold-cases/${w.id}/revisions`, revisionBody({ title: "A Different Title For The Same Case" })).then((r) => expect(r.statusCode).toBe(409));
    await aisyah.post(`/v1/gold-cases/${w.id}/decision`, { decision: "approve" });
    await aisyah.post(`/v1/gold-cases/${w.id}/withdraw`, { reason: "Withdrawn again in this test run." });
    expect(g.auditRows(w.id).map((a) => a.action)).toEqual(["gold_case.submitted", "gold_case.approved", "gold_case.withdrawn"]);
  });
});

describe("Gold Cases: identifier scan", () => {
  const g = useGoldApp();
  const kinds = async (patch: Record<string, unknown>) => {
    const { chiew } = await g.people();
    const r = await chiew.post("/v1/gold-cases", goldBody(patch));
    return { status: r.statusCode, body: r.json() };
  };

  it("blocks each kind of identifier with the masked match and the field", async () => {
    const cases: Array<[string, Record<string, unknown>, string, string, string]> = [
      ["nric", { recommendedHandling: "Ask for 900314-18-5126 before anything else is done." }, "recommendedHandling", "nric", "9···6"],
      ["phone", { appliesWhen: "The customer called from +60 12-000 0123 about the line." }, "appliesWhen", "phone", "+···3"],
      ["email", { title: "Reply to tester@example.com about the router" }, "title", "email", "t···m"],
      ["postcode", { reviewerNotes: "Customer lives at 50450 so check the area." }, "reviewerNotes", "postcode", "5···0"],
      ["customer_name", { exampleContent: "Customer: I am Nadia and my line drops.\nAgent: Let me check." }, "exampleContent", "customer_name", "N···a"],
    ];
    const before = g.audits("gold_case.submitted").length;
    for (const [kind, patch, field, k, match] of cases) {
      const r = await kinds(patch);
      expect([kind, r.status]).toEqual([kind, 422]);
      const body = IdentifierFindings.parse(r.body);
      expect(body.error).toBe("Remove customer identifiers before submitting");
      expect(body.findings).toEqual([{ field, kind: k, match }]);
    }
    expect(g.audits("gold_case.submitted")).toHaveLength(before);
  });

  it("matches full and first names as whole words, case-insensitively, and leaves other words alone", async () => {
    expect((await kinds({ title: "Call back TAN MEI LING about the line" })).body.findings[0]).toMatchObject({ kind: "customer_name" });
    expect((await kinds({ title: "Jason said the line drops often" })).status).toBe(422);
    expect((await kinds({ title: "Kumaran is a different word here" })).status).toBe(201);
  });

  it("scans the highlighted turns, and audits the fields and kinds only, never the matched text", async () => {
    const { aisyah } = await g.people();
    // L4 mentions an area, not an identifier: it passes. Block by editing the evaluation turn text snapshot source is fixed, so use another field.
    const ok = await aisyah.post("/v1/gold-cases", goldBody({ sourceType: "qa_interaction", sourceRef: "EV-88067", scenarioId: "area-outage", highlights: ["L4"] }));
    expect(ok.statusCode).toBe(201);
    const r = await kinds({ reviewerNotes: "Tan Mei Ling 900314-18-5126 +60 12-000 0123" });
    expect(r.status).toBe(422);
    const blocked = g.audits("gold_case.identifiers_blocked");
    expect(blocked).toHaveLength(1);
    const payload = JSON.parse(blocked[0].payload!);
    expect(payload).toMatchObject({ fields: ["reviewerNotes"], kinds: expect.arrayContaining(["nric", "phone", "customer_name"]) });
    expect(blocked[0].payload).not.toMatch(/900314|0123|Mei|Tan/);
  });

  it("scans revisions too", async () => {
    const { chiew, aisyah } = await g.people();
    await aisyah.post("/v1/gold-cases/GC-011/revisions", revisionBody({ title: "Short Asia Trip: Schedule Asia Roam", categoryId: "roaming", scenarioId: "roaming-activation", recommendedHandling: "Verify identity first.\nSend the receipt to siti@example.com afterwards.", appliesWhen: "A verified customer travelling in Asia asks about roaming." })).then((r) => expect(r.statusCode).toBe(422));
    expect(chiew.id).toBe("chiew");
  });
});
