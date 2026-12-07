import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { NADIA, MEI, SCRATCH, T, action, airis, clickAction, closeWith, dbRowsFrom, goTo, openCustomerDetails, rewriteAndSend, row, select, thread } from "./helpers";
import { GOLD_WEB, PORTS, startStack, type Stack } from "./gold-stack";

/**
 * Gold Case Management and Gold Case Playbooks, in the order of the demo walk in docs/gold-cases.md section 9.
 * It runs on its own stack (see gold-stack.ts) so it starts from a clean database. The people only click what the UI offers.
 * One test per acceptance check in section 10. Screenshots (deviceScaleFactor 2) go to <E2E_OUT_DIR>/gold.
 */
let stack: Stack;
let page: Page;
const external: string[] = [];
const pageErrors: string[] = [];
const SHOTS = `${SCRATCH}/gold`;
const DB = `${SCRATCH}/e2e-gold.db`;
const rows = <R = Record<string, unknown>>(sql: string, ...p: unknown[]) => dbRowsFrom<R>(DB, sql, ...p);
const audit = (a: string, target?: string) => rows<{ actor: string; target: string | null; payload: string | null }>(`SELECT actor, target, payload FROM audit_events WHERE action = ?${target ? " AND target = ?" : ""} ORDER BY rowid`, ...(target ? [a, target] : [a]));
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });

/** Ids that later tests need. */
const ids = { chiewCase: "", qaCase: "", authoredCase: "", playbook: "" };

test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  stack = await startStack();
  const ctx = await browser.newContext({ baseURL: GOLD_WEB, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  page = await ctx.newPage();
  page.on("request", (r) => { const u = r.url(); if (/^(data|blob|about):/.test(u)) return; const h = new URL(u).hostname; if (h !== "127.0.0.1" && h !== "localhost") external.push(u); });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Simulator", exact: true }).click();
  await page.getByRole("button", { name: "Enter the Simulator" }).click();
  await expect(page.getByRole("heading", { name: "My Chats" })).toBeVisible({ timeout: T });
});
test.afterAll(async () => { await page?.context().close(); stack?.stop(); });

// ---------- helpers ----------

const chip = () => page.getByRole("button", { name: /^Signed in as/ });
async function switchTo(name: string, role: string) {
  await chip().click();
  await page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByTestId("person-chip")).toHaveText(`${name} · ${role}`, { timeout: T });
}
const sections = () => page.getByRole("navigation", { name: "Gold Cases Sections" });
async function openSection(name: "Library" | "Review Queue" | "Playbooks") {
  await sections().getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(sections().getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute("aria-current", "page");
}
const guidance = () => airis(page).getByRole("region", { name: "Gold Case Guidance" });
const nextStep = () => guidance().locator(".gc-next");
async function showChecklist() {
  const b = guidance().getByRole("button", { name: /Full Checklist/ });
  if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
  return guidance().getByRole("list", { name: "Full Checklist" });
}
const item = (id: string) => guidance().locator(`[data-item="${id}"]`);
const queueRow = (id: string) => page.locator(`tr[data-queue="${id}"]`);

async function fillCase(title: string, applies: string, handling: string) {
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("When It Applies", { exact: true }).fill(applies);
  await page.getByLabel("Recommended Handling", { exact: true }).fill(handling);
}

// ---------- walk step 1: guidance for Nadia (real versus authored labels, next step and confirm) ----------

test("Header: the person chip shows name and role, and Switch Demo User lists the three people", async () => {
  await expect(page.getByTestId("person-chip")).toHaveText("Chiew · Agent");
  await chip().click();
  const menu = page.getByRole("menu", { name: "Switch Demo User" });
  await expect(menu.getByRole("menuitemradio")).toHaveCount(3, { timeout: T });
  for (const n of ["Chiew", "Aisyah R.", "Daniel T."]) await expect(menu.getByRole("menuitemradio", { name: new RegExp(`^${n.replace(".", "\\.")}`) })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});

test("Real versus authored labels: Nadia's card shows GC-1001 as a real case and GC-1002 as a worked example, never GC-1008", async () => {
  await page.getByRole("button", { name: /Go Available/ }).click();
  await expect(row(page, NADIA)).toBeVisible({ timeout: T });
  await select(page, NADIA);
  await expect(guidance()).toBeVisible({ timeout: T });
  await expect(guidance().getByRole("heading", { name: "Gold Case Guidance" })).toBeVisible();
  const real = guidance().locator('[data-citation="GC-1001"]');
  const authored = guidance().locator('[data-citation="GC-1002"]');
  await expect(real).toContainText("Real Resolved Case · DEMO-102977");
  await expect(real.locator(".gc-chip-real")).toBeVisible();
  await expect(authored).toContainText("Worked Example · Authored, Not a Real Customer Outcome");
  await expect(authored.locator(".gc-chip-authored")).toBeVisible();
  await expect(authored.locator(".gc-chip-real")).toHaveCount(0);
  await expect(authored.locator(".gc-chip")).not.toContainText(/resolved/i);
  await expect(guidance().locator('[data-citation="GC-1008"]')).toHaveCount(0);
  await expect(guidance()).not.toContainText("GC-1008");
  // the guidance sits under the Case Check card, in the Airis column
  const order = await airis(page).locator("section").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  expect(order.indexOf("Gold Case Guidance")).toBe(order.indexOf("Case Check") + 1);
});

test("Next step and confirm: verification and Tokyo tick themselves, the add-on check asks Chiew, the trip length offers two paths", async () => {
  // Nothing is verified yet: the first step is Daisy's own check of identity, with no Confirm button
  await expect(nextStep()).toContainText("Identity verified with the three approved checks");
  await expect(nextStep().getByRole("button", { name: "Confirm", exact: true })).toHaveCount(0);
  await clickAction(page, "Verify Identity");
  await expect(airis(page).getByText(/Verified by Airis/)).toBeVisible({ timeout: T });

  await expect(guidance().getByRole("button", { name: /^Show Full Checklist \(\d of 7 Done\)$/ })).toBeVisible({ timeout: T });
  const list = await showChecklist();
  await expect(list.locator('[data-item="v1"]')).toHaveAttribute("data-status", "done", { timeout: T });
  await expect(item("v1")).toContainText("From System Data");
  await expect(item("v1")).toContainText("Identity verified · 3 of 3 checks");
  await expect(item("v2")).toHaveAttribute("data-status", "done");
  await expect(item("v2")).toContainText("From Conversation");
  await expect(item("v2")).toContainText(/Tokyo/);

  // The add-on check is the one Daisy cannot do: it asks the agent
  await expect(nextStep()).toContainText("No roaming add-on is already active on the line");
  await nextStep().getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(item("v3")).toHaveAttribute("data-status", "done", { timeout: T });
  await expect(item("v3")).toContainText("Confirmed by You");

  // The trip-length decision offers one button per path
  await expect(nextStep()).toContainText("Ask how long the trip is and offer the matching add-on");
  await expect(nextStep().getByRole("button")).toHaveCount(2);
  await expect(nextStep().getByRole("button", { name: /The trip is 7 days or less/ })).toBeVisible();
  await expect(nextStep().getByRole("button", { name: /The trip is longer than 7 days/ })).toBeVisible();
  await nextStep().getByRole("button", { name: /The trip is 7 days or less/ }).click();
  await expect(item("s1")).toHaveAttribute("data-status", "done", { timeout: T });
  await expect(item("s1")).toContainText("Path: The trip is 7 days or less");
  expect(audit("playbook.item_confirmed")).toHaveLength(2);
  const branch = JSON.parse(audit("playbook.item_confirmed")[1].payload ?? "{}");
  expect(branch).toMatchObject({ playbookId: "PB-2001", itemId: "s1", branch: 0 });

  // The 7-day price is said in the chat: Daisy ticks the price step from the conversation
  await clickAction(page, "Use Suggested Reply");
  await clickAction(page, "Send");
  await expect(page.getByRole("alert").filter({ hasText: "Message Blocked" })).toBeVisible({ timeout: T });
  await rewriteAndSend(page);
  await expect(thread(page).getByText(/Asia Roam is RM 38 for 7 days/).first()).toBeVisible({ timeout: T });
  await expect(item("s2")).toHaveAttribute("data-status", "done", { timeout: T });
  await expect(item("s2")).toContainText("From Conversation");
  // STP flag shows on s3 as a label only
  await expect(item("s3")).toContainText("STP Candidate · Not Automated");
  await expect(guidance()).toContainText("Approval publishes agent guidance only. It does not authorise automated execution.");

  // Screenshot of the busiest Workbench state at 1366 x 768
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(action(page, "Close Chat")).toBeVisible();
  const composerBox = (await page.getByRole("textbox", { name: "Reply" }).boundingBox())!;
  expect(composerBox.y + composerBox.height, "the composer stays in view").toBeLessThanOrEqual(768);
  const col = await airis(page).evaluate((el) => ({ scrolls: el.scrollHeight > el.clientHeight, overflowY: getComputedStyle(el).overflowY }));
  expect(col.overflowY, "the Airis column scrolls on its own").toBe("auto");
  await airis(page).evaluate((el) => { el.scrollTop = 0; });
  await shot("workbench-gold-case-guidance-1366x768");
  await guidance().scrollIntoViewIfNeeded();
  await page.setViewportSize({ width: 1440, height: 900 });
});

// ---------- walk step 2: resolved case nomination ----------

test("Path 1, Case review: closing Nadia as Resolved offers Nominate as Gold Case, prefilled with DEMO-104233", async () => {
  await closeWith(page, "Resolved");
  await expect(airis(page).getByText("Chat Closed", { exact: true })).toBeVisible({ timeout: T });
  const nominate = airis(page).getByRole("link", { name: "Nominate as Gold Case" });
  await expect(nominate).toBeVisible();
  await nominate.click();
  await expect(page).toHaveURL(/\/gold-cases\/new\?sourceType=resolved_case&sourceRef=DEMO-\d+/);
  await expect(page.getByText(/Resolved Case DEMO-104233/)).toBeVisible({ timeout: T });
  await expect(page.getByLabel("Category", { exact: true })).toHaveValue("roaming");
  await expect(page.getByLabel("Scenario", { exact: true })).toHaveValue("roaming-activation");
  await expect(page.getByText("A high QA score does not publish a Gold Case. A different authorised reviewer must approve it.")).toBeVisible();
});

test("Identifier scan: a customer name is refused inline by field, the audit row holds no match, then the clean submission goes to Aisyah R.", async () => {
  const APPLIES = "A verified traveller going to Asia for a week or less asks whether their data will work abroad.";
  const HANDLING = "Verify identity with the three approved checks before discussing the account.\nOffer Asia Roam 7D: RM 38 for 7 days with 5 GB of data, for a trip of 7 days or less.\nNever promise there will be no extra charges.\nSchedule the add-on from the departure date.";
  await fillCase("Short Trip: Quote Asia Roam 7D and Schedule It", APPLIES, `${HANDLING}\nThank Nadia for waiting.`);
  const submit = page.getByRole("button", { name: "Submit for Review", exact: true });
  await expect(submit, "needs the identifiers box ticked").toBeDisabled();
  await page.getByRole("checkbox", { name: /I removed customer identifiers/ }).check();
  await expect(submit).toBeEnabled();
  await submit.click();
  const field = page.locator(".gc-field", { has: page.getByLabel("Recommended Handling", { exact: true }) });
  await expect(field.getByRole("alert")).toContainText(/customer name/i, { timeout: T });
  await expect(field.getByRole("alert")).toContainText("N···a");
  await expect(page.getByRole("alert").filter({ hasText: "Remove customer identifiers before submitting" })).toBeVisible();
  const blocked = audit("gold_case.identifiers_blocked");
  expect(blocked).toHaveLength(1);
  expect(blocked[0].payload ?? "").not.toMatch(/Nadia/);

  await page.getByLabel("Recommended Handling", { exact: true }).fill(HANDLING);
  await submit.click();
  const sent = page.getByRole("status").filter({ hasText: "Sent to Aisyah R. for review" });
  await expect(sent).toBeVisible({ timeout: T });
  ids.chiewCase = ((await sent.getByRole("link", { name: /^Open GC-/ }).textContent()) ?? "").replace("Open ", "").trim();
  expect(ids.chiewCase).toMatch(/^GC-\d+$/);
  const [r] = rows<{ status: string; live_version: number | null; source_type: string; source_ref: string | null }>("SELECT status, live_version, source_type, source_ref FROM gold_cases WHERE id = ?", ids.chiewCase);
  expect(r).toMatchObject({ status: "pending_review", live_version: null, source_type: "resolved_case", source_ref: "DEMO-104233" });
});

// ---------- walk step 3: QA nomination ----------

test("Path 2, Quality monitoring: Aisyah nominates EV-88067, highlights turns, sees QA 83/100 as evidence and it goes to Daniel", async () => {
  await switchTo("Aisyah R.", "QA Reviewer");
  await goTo(page, "Quality and ROI");
  await page.getByRole("tab", { name: "Post-Call Voice Evaluation", exact: true }).click();
  await page.getByRole("link", { name: "Nominate as Gold Case" }).click();
  await expect(page).toHaveURL(/sourceType=qa_interaction&sourceRef=EV-88067/);
  await expect(page.getByText(/DEMO-103154/).first()).toBeVisible({ timeout: T });
  await expect(page.getByText("QA Score 83 / 100")).toBeVisible();
  await expect(page.getByText(/does not publish anything/)).toBeVisible();
  await expect(page.getByLabel("Category", { exact: true })).toHaveValue("broadband");
  await expect(page.getByLabel("Scenario", { exact: true })).toHaveValue("area-outage");
  // evidence is read only: no field to type a score
  await expect(page.getByRole("spinbutton")).toHaveCount(0);

  const submit = page.getByRole("button", { name: "Submit for Review", exact: true });
  await fillCase("Area Outage: Name the Outage, Give an Honest Update", "A customer reports no service and an area outage is already confirmed.", "Verify identity first.\nName the outage and say engineers are on site.\nOnly promise a call-back that a follow-up task will deliver.");
  await page.getByRole("checkbox", { name: /I removed customer identifiers/ }).check();
  await expect(submit, "at least one turn must be highlighted").toBeDisabled();
  await page.getByRole("checkbox", { name: /^Highlight turn L0,/ }).check();
  await page.getByRole("checkbox", { name: /^Highlight turn L4,/ }).check();
  await expect(submit).toBeEnabled();
  await submit.click();
  const sent = page.getByRole("status").filter({ hasText: "Sent to Daniel T. for review" });
  await expect(sent).toBeVisible({ timeout: T });
  ids.qaCase = ((await sent.getByRole("link", { name: /^Open GC-/ }).textContent()) ?? "").replace("Open ", "").trim();
  const [r] = rows<{ status: string; source_type: string; source_ref: string }>("SELECT status, source_type, source_ref FROM gold_cases WHERE id = ?", ids.qaCase);
  expect(r, "QA 83 out of 100 creates nothing on its own: it waits for a second person").toMatchObject({ status: "pending_review", source_type: "qa_interaction", source_ref: "EV-88067" });
  const turns = rows<{ highlighted_turns: string }>("SELECT highlighted_turns FROM gold_case_versions WHERE gold_case_id = ?", ids.qaCase)[0].highlighted_turns;
  expect((JSON.parse(turns) as { id: string }[]).map((t) => t.id)).toEqual(["L0", "L4"]);
});

// ---------- walk steps 4: compare and return ----------

test("Compare and return with a reason: Same Category shows the duplicate and scenario hints, and Return needs a reason", async () => {
  await goTo(page, "Gold Cases");
  await openSection("Review Queue");
  await expect(queueRow(ids.chiewCase)).toBeVisible({ timeout: T });
  await expect(queueRow(ids.chiewCase)).toContainText("Assigned to Me");
  await expect(queueRow(ids.chiewCase).getByText("Gold Case", { exact: true })).toBeVisible();
  await queueRow(ids.chiewCase).getByRole("link", { name: ids.chiewCase }).click();

  const same = page.getByRole("region", { name: "Same Category" });
  await expect(same).toBeVisible({ timeout: T });
  await expect(same.locator('[data-compare="GC-1001"]')).toContainText(/Possible Duplicate · \d+% Similar/);
  await expect(same.locator('[data-compare="GC-1002"]')).toContainText("Same Scenario · Check the Handling Agrees");
  await expect(same.locator('[data-compare="GC-1008"]')).toContainText("Same Scenario · Check the Handling Agrees");
  await expect(same.locator('[data-compare="GC-1001"] .gc-chip-real')).toBeVisible();
  await expect(same.locator('[data-compare="GC-1002"] .gc-chip-authored')).toBeVisible();
  await shot("review-detail-same-category");

  const ret = page.getByRole("button", { name: "Return With Reason", exact: true });
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await expect(ret, "a reason is required").toBeDisabled();
  await page.getByLabel("Note or Reason").fill("Same as GC-1001 for a 7-day trip. Add what is different, then resubmit.");
  await expect(ret).toBeEnabled();
  await ret.click();
  await expect(page.getByText("Returned", { exact: true }).first()).toBeVisible({ timeout: T });
  await expect(page.getByText(/Same as GC-1001 for a 7-day trip/).first()).toBeVisible();
  const [v] = rows<{ status: string; decision_note: string; decided_by: string }>("SELECT status, decision_note, decided_by FROM gold_case_versions WHERE gold_case_id = ?", ids.chiewCase);
  expect(v).toMatchObject({ status: "returned", decided_by: "aisyah" });
  expect(audit("gold_case.returned", ids.chiewCase)).toHaveLength(1);
  await expect(page.getByRole("region", { name: "Audit Timeline" })).toContainText(/Returned/);
  await expect(page.getByRole("region", { name: "Version History" })).toContainText("Version 1");
});

test("Library: search, the three filters, status pills and source chips", async () => {
  await openSection("Library");
  const table = page.getByRole("table", { name: "Gold Cases" });
  await expect(table.getByRole("columnheader")).toHaveText(["ID", "Title", "Category › Scenario", "Source", "Status", "Submitted By", "Approved By", "Last Approved", "Review Notes"]);
  await expect(table.locator("tr[data-gc]").first()).toBeVisible({ timeout: T });
  const r = (id: string) => table.locator(`tr[data-gc="${id}"]`);
  await expect(r("GC-1001")).toContainText("Approved");
  await expect(r("GC-1001").locator(".gc-chip-real")).toContainText("Real Case · Resolved");
  await expect(r("GC-1002").locator(".gc-chip-authored")).toContainText("Authored Example");
  await expect(r("GC-1005")).toContainText("Pending Review");
  await expect(r("GC-1006")).toContainText("Returned");
  await expect(r("GC-1007")).toContainText("Withdrawn");
  await expect(r(ids.qaCase).locator(".gc-chip-real")).toContainText("Real Case · QA Reviewed");
  await shot("library");

  await page.getByLabel("Search Gold Cases").fill("technician");
  await expect(r("GC-1004")).toBeVisible({ timeout: T });
  await expect(r("GC-1001")).toHaveCount(0);
  await page.getByLabel("Search Gold Cases").fill("");
  await page.getByLabel("Source Type").selectOption("authored_example");
  await expect(r("GC-1001")).toHaveCount(0, { timeout: T });
  await expect(r("GC-1002")).toBeVisible();
  await page.getByLabel("Source Type").selectOption("");
  await page.getByLabel("Status", { exact: true }).selectOption("withdrawn");
  await expect(table.locator("tr[data-gc]")).toHaveCount(1, { timeout: T });
  await page.getByLabel("Status", { exact: true }).selectOption("");
  await page.getByLabel("Category", { exact: true }).selectOption("billing");
  await expect(r("GC-1006")).toBeVisible({ timeout: T });
  await expect(r("GC-1001")).toHaveCount(0);
  await page.getByLabel("Category", { exact: true }).selectOption("");
  await page.getByLabel("Search Gold Cases").fill("zzzz-nothing");
  await expect(page.getByText("No Gold Cases Match")).toBeVisible({ timeout: T });
  await page.getByLabel("Search Gold Cases").fill("");
});

// ---------- walk step 5: authored example ----------

test("Path 3, Worked example: Aisyah uploads one .md file (50 KB limit), edits nothing, and it goes to Daniel", async () => {
  await page.getByRole("link", { name: "New Submission" }).click();
  await page.getByRole("radio", { name: "Authored Example" }).check();
  await expect(page.getByText(/never as a real customer outcome/)).toBeVisible();
  await expect(page.getByText("Upload One File (.txt or .md)")).toBeVisible();
  await page.getByLabel("Category", { exact: true }).selectOption("sim");
  await page.getByLabel("Scenario", { exact: true }).selectOption("sim-replacement-delivery");
  await fillCase("SIM Replacement: Tell the Truth About the Delivery Date", "A replacement SIM has not arrived and the courier shows no update.", "Check the courier status and share the tracking link.\nGive one firm delivery date.\nOffer a store pickup if the SIM is needed sooner.");

  // too large and wrong type are refused
  const file = page.getByLabel("Upload One File (.txt or .md)");
  await file.setInputFiles({ name: "big.md", mimeType: "text/markdown", buffer: Buffer.alloc(60 * 1024, "a") });
  await expect(page.getByRole("alert").filter({ hasText: "larger than 50 KB" })).toBeVisible();
  await file.setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  await expect(page.getByRole("alert").filter({ hasText: "Upload a .txt or .md file" })).toBeVisible();
  expect(await file.evaluate((el) => (el as HTMLInputElement).multiple), "one file only").toBe(false);

  const md = "Agent: Your replacement SIM is with the courier and should reach you on Thursday.\nAgent: Here is the tracking link. If it is not with you by Thursday evening, you can collect one from any store.\n";
  const path = `${SHOTS}/sim-delivery-example.md`;
  writeFileSync(path, md);
  await file.setInputFiles(path);
  await expect(page.getByText("Loaded sim-delivery-example.md")).toBeVisible();
  await expect(page.getByLabel("Write the Example", { exact: true })).toHaveValue(/tracking link/);
  await page.getByRole("checkbox", { name: /I removed customer identifiers/ }).check();
  await page.getByRole("button", { name: "Submit for Review", exact: true }).click();
  const sent = page.getByRole("status").filter({ hasText: "Sent to Daniel T. for review" });
  await expect(sent).toBeVisible({ timeout: T });
  ids.authoredCase = ((await sent.getByRole("link", { name: /^Open GC-/ }).textContent()) ?? "").replace("Open ", "").trim();
  const [r] = rows<{ source_type: string; source_ref: string | null; content: string }>("SELECT g.source_type, g.source_ref, v.content FROM gold_cases g JOIN gold_case_versions v ON v.gold_case_id = g.id WHERE g.id = ?", ids.authoredCase);
  expect(r.source_type).toBe("authored_example");
  expect(r.source_ref).toBeNull();
  expect(JSON.parse(r.content)).toMatchObject({ exampleFileName: "sim-delivery-example.md" });
});

test("Three paths reach one queue: a resolved case revision, a QA nomination and an authored example wait together, with the right chips", async () => {
  // Chiew's returned case is edited and sent again (a new version), joining the other two
  await page.goto(`/gold-cases/${ids.chiewCase}`);
  await switchTo("Chiew", "Agent");
  await expect(page.getByRole("button", { name: "Edit and Resubmit" })).toBeVisible({ timeout: T });
  await page.getByRole("button", { name: "Edit and Resubmit" }).click();
  await page.getByLabel("When It Applies", { exact: true }).fill("A verified traveller asks about data abroad for a short trip, and no add-on is active yet.");
  await page.getByRole("checkbox", { name: /I removed customer identifiers/ }).check();
  await page.getByRole("button", { name: "Resubmit for Review", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent to Aisyah R. for review" })).toBeVisible({ timeout: T });

  await openSection("Review Queue");
  for (const id of [ids.chiewCase, ids.qaCase, ids.authoredCase]) await expect(queueRow(id)).toBeVisible({ timeout: T });
  await expect(queueRow(ids.chiewCase).locator(".gc-chip-real")).toContainText("Real Case · Resolved");
  await expect(queueRow(ids.qaCase).locator(".gc-chip-real")).toContainText("Real Case · QA Reviewed");
  await expect(queueRow(ids.authoredCase).locator(".gc-chip-authored")).toContainText("Authored Example");
  await expect(sections().getByRole("link", { name: /^Review Queue/ })).toContainText(/\d+/);
  const types = new Set(rows<{ source_type: string }>("SELECT g.source_type FROM gold_cases g JOIN gold_case_versions v ON v.gold_case_id = g.id WHERE v.status = 'pending_review'").map((x) => x.source_type));
  expect([...types].sort()).toEqual(["authored_example", "qa_interaction", "resolved_case"]);
  // Assigned to Me comes first
  await switchTo("Aisyah R.", "QA Reviewer");
  await expect(page.locator("tr[data-queue]").first()).toHaveAttribute("data-mine", "true", { timeout: T });
});

// ---------- walk step 6: playbook ----------

test("Playbook draft gate: Draft With Airis shows where the cases differ and Submit for Review stays off until each path says when", async () => {
  // Before approval: Mei Ling's card has the approved cases but no broadband playbook yet
  await switchTo("Chiew", "Agent");
  await goTo(page, "Workbench");
  await expect(row(page, MEI)).toBeVisible({ timeout: T });
  await select(page, MEI);
  await expect(guidance()).toBeVisible({ timeout: T });
  await expect(guidance().locator('[data-citation="GC-1003"]')).toBeVisible();
  await expect(guidance().getByText(/^Playbook ·/)).toHaveCount(0);

  await switchTo("Aisyah R.", "QA Reviewer");
  await goTo(page, "Gold Cases");
  await openSection("Playbooks");
  await expect(page.locator('tr[data-pb="PB-2001"]')).toContainText("Approved", { timeout: T });
  await page.getByRole("link", { name: "New Playbook" }).click();
  await page.getByLabel("Category", { exact: true }).selectOption("broadband");
  await page.getByLabel("Scenario", { exact: true }).selectOption("intermittent-connection");
  const draft = page.getByRole("button", { name: "Draft With Airis", exact: true });
  await expect(draft).toBeDisabled();
  await page.getByRole("checkbox", { name: /GC-1003/ }).check();
  await page.getByRole("checkbox", { name: /GC-1004/ }).check();
  await expect(page.locator("label", { hasText: "GC-1003" }).locator(".gc-chip-real")).toBeVisible();
  await expect(page.locator("label", { hasText: "GC-1004" }).locator(".gc-chip-authored")).toBeVisible();
  await expect(draft).toBeEnabled();
  await draft.click();

  const diff = page.getByRole("region", { name: "Where the Linked Cases Differ" });
  await expect(diff).toBeVisible({ timeout: T });
  await expect(diff).toContainText("What to do after the line test");
  await expect(diff).toContainText("GC-1003");
  await expect(diff).toContainText("GC-1004");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Intermittent Connection on All Devices");
  await expect(page.getByLabel("Check 2 Text")).not.toHaveValue("");
  await expect(page.getByLabel("Step 1 Text")).toHaveValue(/line test/i);
  const when = diff.getByLabel("When does this path apply?");
  await expect(when).toHaveCount(2);
  await expect(diff.getByText("Needs an Answer")).toHaveCount(2);
  const submit = page.getByRole("button", { name: "Submit for Review", exact: true });
  await expect(submit).toBeDisabled();
  await expect(page.getByTestId("still-needed")).toContainText("Say when each path applies (2 left)");
  await shot("playbook-editor-differences");

  await when.nth(0).fill("The line test passes");
  await expect(diff.getByText("Needs an Answer")).toHaveCount(1);
  await expect(submit, "one path is still empty").toBeDisabled();
  await when.nth(1).fill("The line test shows a fault");
  await expect(diff.getByText("Needs an Answer")).toHaveCount(0);

  // The editor is short and easy to edit: move a step, add one, remove it
  await page.getByRole("button", { name: "Move Step 1 Down" }).click();
  await expect(page.getByLabel("Step 2 Text")).toHaveValue(/line test from the Fibre tools/i);
  await page.getByRole("button", { name: "Move Step 2 Up" }).click();
  await page.getByRole("button", { name: "Add a Step", exact: true }).click();
  await page.getByRole("button", { name: /^Remove Step 5$/ }).click();
  await page.getByLabel("Check 2 Text").fill("Ask when the drops happen and whether all devices are affected");
  await expect(page.getByLabel("How Daisy Checks This").nth(1)).toBeVisible();
  await expect(submit).toBeEnabled();
  await submit.click();
  const sent = page.getByRole("status").filter({ hasText: "Sent to Daniel T. for review" });
  await expect(sent).toBeVisible({ timeout: T });
  ids.playbook = ((await sent.getByRole("link", { name: /^Open PB-/ }).textContent()) ?? "").replace("Open ", "").trim();
  const [p] = rows<{ status: string; live_version: number | null }>("SELECT status, live_version FROM playbooks WHERE id = ?", ids.playbook);
  expect(p).toMatchObject({ status: "pending_review", live_version: null });
  expect(audit("playbook.drafted")).toHaveLength(1);
});

// ---------- walk step 7: Daniel approves, flags STP, withdraws ----------

test("A second person must approve: Aisyah cannot decide her own QA nomination, and the server says so", async () => {
  await page.goto(`/gold-cases/${ids.qaCase}`);
  await expect(page.getByRole("button", { name: "Edit and Resubmit" }).or(page.getByText(/Only the assigned reviewer/)).first()).toBeVisible({ timeout: T });
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Return With Reason", exact: true })).toHaveCount(0);
  await expect(page.getByText("Only the assigned reviewer can decide this version.")).toBeVisible();
  // Even straight to the API, the answer is the same
  const denied = await page.evaluate(async (id) => {
    const token = (JSON.parse(sessionStorage.getItem("airis.session") ?? "{}") as { token?: string }).token ?? "";
    const r = await fetch(`/v1/gold-cases/${id}/decision`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ decision: "approve" }) });
    return { status: r.status, body: (await r.json()) as { error: string } };
  }, ids.qaCase);
  expect(denied.status).toBe(403);
  expect(denied.body.error).toBe("You submitted this. A different authorised reviewer must approve it.");
  expect(rows<{ status: string }>("SELECT status FROM gold_cases WHERE id = ?", ids.qaCase)[0].status).toBe("pending_review");
  // Chiew has no review permission: no review buttons and no New Playbook
  await switchTo("Chiew", "Agent");
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toHaveCount(0);
  await goTo(page, "Quality and ROI");
  await page.getByRole("tab", { name: "Post-Call Voice Evaluation", exact: true }).click();
  await expect(page.getByRole("link", { name: "Nominate as Gold Case" })).toBeVisible({ timeout: T });
});

test("Approval: Daniel approves the playbook and the QA nomination, flags step s1 as an STP candidate, and nothing is automated", async () => {
  await switchTo("Daniel T.", "Team Lead");
  await goTo(page, "Gold Cases");
  await openSection("Review Queue");
  await expect(page.locator("tr[data-queue]").first()).toHaveAttribute("data-mine", "true", { timeout: T });
  await expect(queueRow(ids.playbook).getByText("Playbook", { exact: true })).toBeVisible();
  await expect(queueRow(ids.playbook)).toContainText("Assigned to Me");

  await queueRow(ids.qaCase).getByRole("link", { name: ids.qaCase }).click();
  await expect(page.getByRole("region", { name: "Evidence" })).toContainText("QA Score 83 / 100", { timeout: T });
  await expect(page.getByRole("region", { name: "Evidence" })).toContainText("Highlighted");
  await expect(page.getByText("Evidence only · A QA score never publishes a Gold Case")).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible({ timeout: T });
  expect(rows<{ status: string; live_version: number }>("SELECT status, live_version FROM gold_cases WHERE id = ?", ids.qaCase)[0]).toMatchObject({ status: "approved", live_version: 1 });
  expect(audit("gold_case.approved", ids.qaCase)[0].actor).toBe("daniel");

  await page.goto(`/gold-cases/playbooks/${ids.playbook}`);
  await expect(page.getByText("Approval publishes agent guidance only. It does not authorise automated execution.")).toBeVisible({ timeout: T });
  const step = page.locator('li[data-step="s1"]');
  await expect(step).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Live Version 1/ })).toBeVisible({ timeout: T });
  const stp = page.getByRole("checkbox", { name: /Flag step .* as an STP candidate/ }).first();
  await stp.check();
  await expect(page.locator('li[data-step="s1"]').getByText("STP Candidate · Not Automated")).toBeVisible({ timeout: T });
  expect(audit("playbook.stp_flagged", ids.playbook)).toHaveLength(1);
  expect(rows<{ status: string; live_version: number }>("SELECT status, live_version FROM playbooks WHERE id = ?", ids.playbook)[0]).toMatchObject({ status: "approved", live_version: 1 });
  await expect(page.getByRole("heading", { name: /Live Version 1/ }), "an STP flag is not a new version").toBeVisible();

  await goTo(page, "Gold Cases");
  await openSection("Review Queue");
  await expect(queueRow(ids.playbook)).toHaveCount(0, { timeout: T });
  await expect(queueRow(ids.qaCase)).toHaveCount(0);
});

test("A second person must approve before Agent Assist shows it: Mei Ling's card now shows the broadband playbook, and Line Check ticks itself", async () => {
  await switchTo("Chiew", "Agent");
  await goTo(page, "Workbench");
  await select(page, MEI);
  await expect(guidance()).toBeVisible({ timeout: T });
  await expect(guidance()).toContainText(new RegExp(`Playbook · Intermittent Connection on All Devices`), { timeout: T });
  await expect(nextStep()).toContainText("Identity verified with the three approved checks");
  await expect(guidance().getByText("Approval publishes agent guidance only. It does not authorise automated execution.")).toBeVisible();
  await clickAction(page, "Use Suggested Reply");
  await expect(thread(page).getByText(/running a line check now/).first()).toBeVisible({ timeout: T }).catch(() => undefined);
  await clickAction(page, "Send");
  await expect(thread(page).getByText(/running a line check now/).first()).toBeVisible({ timeout: T });
  await showChecklist();
  await expect(item("s1")).toHaveAttribute("data-status", "done", { timeout: T });
  await expect(item("s1")).toContainText("From Conversation");
  await expect(item("s1")).toContainText("STP Candidate · Not Automated");
  // The decision after the line test lists both paths with the "when" Aisyah wrote
  await expect(item("s2")).toContainText(/Act on the line test result/);
});

test("Withdrawal removes the guidance: Daniel withdraws GC-1002, PB-2001 is suspended, and Nadia's card loses both", async () => {
  await select(page, NADIA).catch(async () => { await goTo(page, "Workbench"); await select(page, NADIA); });
  await expect(guidance().locator('[data-citation="GC-1002"]')).toBeVisible({ timeout: T });
  await expect(guidance()).toContainText("Playbook · Roaming Activation Before Travel");
  const nadiaChat = airis(page);
  await expect(nadiaChat).toBeVisible();

  await switchTo("Daniel T.", "Team Lead");
  await page.goto("/gold-cases/GC-1002");
  await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toBeVisible({ timeout: T });
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  const confirm = page.getByRole("button", { name: "Confirm Withdraw", exact: true });
  await expect(confirm, "a reason is required").toBeDisabled();
  await page.getByLabel("Reason for Withdrawing").fill("The 30-day price changed on 1 December. Rewrite it before it returns.");
  await confirm.click();
  await expect(page.getByText("Withdrawn", { exact: true }).first()).toBeVisible({ timeout: T });
  expect(audit("gold_case.withdrawn", "GC-1002")).toHaveLength(1);
  expect(audit("playbook.suspended", "PB-2001")).toHaveLength(1);

  await goTo(page, "Gold Cases");
  await openSection("Playbooks");
  const pb = page.locator('tr[data-pb="PB-2001"]');
  await expect(pb).toContainText("Suspended", { timeout: T });
  await expect(pb).toContainText("Linked Gold Case GC-1002 was withdrawn");
  await pb.getByRole("link", { name: "PB-2001", exact: true }).click();
  await expect(page.getByText(/Suspended\./).first()).toBeVisible({ timeout: T });

  await switchTo("Chiew", "Agent");
  await goTo(page, "Workbench");
  await select(page, NADIA);
  await expect(guidance().locator('[data-citation="GC-1001"]')).toBeVisible({ timeout: T });
  await expect(guidance().locator('[data-citation="GC-1002"]')).toHaveCount(0);
  await expect(guidance().getByText(/Playbook ·/)).toHaveCount(0);
  await expect(guidance().locator('[data-citation="GC-1008"]')).toHaveCount(0);
});

test("Live refresh: while Nadia's chat is open, a withdrawal by another person removes the card without a reload", async () => {
  // A second browser context plays Daniel, withdrawing GC-1001, while Chiew keeps Nadia open
  const second = await page.context().browser()!.newContext({ baseURL: GOLD_WEB, viewport: { width: 1440, height: 900 } });
  const other = await second.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Simulator", exact: true }).click();
  await other.getByRole("button", { name: "Enter the Simulator" }).click();
  await expect(other.getByRole("heading", { name: "My Chats" })).toBeVisible({ timeout: T });
  await other.getByRole("button", { name: /^Signed in as/ }).click();
  await other.getByRole("menuitemradio", { name: /^Daniel T\./ }).click();
  await expect(other.getByTestId("person-chip")).toHaveText("Daniel T. · Team Lead", { timeout: T });
  await other.goto("/gold-cases/GC-1001");
  await other.getByRole("button", { name: "Withdraw", exact: true }).click();
  await other.getByLabel("Reason for Withdrawing").fill("Superseded by the newer short-trip case.");
  await expect(guidance().locator('[data-citation="GC-1001"]')).toBeVisible();
  await other.getByRole("button", { name: "Confirm Withdraw", exact: true }).click();
  await expect(other.getByText("Withdrawn", { exact: true }).first()).toBeVisible({ timeout: T });
  await expect(guidance().locator('[data-citation="GC-1001"]'), "the open Workbench refetched on guidance.updated").toHaveCount(0, { timeout: T });
  await second.close();
});

test("Layout and access: the Workbench stays usable at 1366 x 768, the Airis column scrolls and the page does not", async () => {
  for (const size of [{ width: 1366, height: 768 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(size);
    await select(page, MEI);
    await expect(guidance()).toBeVisible({ timeout: T });
    const box = (await page.getByRole("textbox", { name: "Reply" }).boundingBox())!;
    expect(box.y + box.height, `${size.width}: composer in view`).toBeLessThanOrEqual(size.height);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), `${size.width}: the page does not scroll`).toBe(true);
    expect(await airis(page).evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
  }
  // Keyboard: the Show Full Checklist button is reachable and shows a visible focus ring
  const b = guidance().getByRole("button", { name: /Full Checklist/ });
  await b.focus();
  const ring = await b.evaluate((el) => getComputedStyle(el).outlineStyle + " " + getComputedStyle(el).outlineWidth);
  expect(ring).toMatch(/solid 3px/);
  await openCustomerDetails(page).catch(() => undefined);
});

test("Wi-Fi off: no outside requests and no page errors", () => {
  expect(external).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(PORTS.web).toBe(5185);
});
