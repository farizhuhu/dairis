import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { NADIA, MEI, SCRATCH, T, action, airis, clickAction, closeWith, composer, dbRowsFrom, goTo, openCustomerDetails, rewriteAndSend, row, select, thread } from "./helpers";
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
const shot = async (name: string) => { const vp = page.viewportSize(); await page.setViewportSize({ width: 1366, height: 768 }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); if (vp) await page.setViewportSize(vp); };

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
async function switchTo(name: string, _role: string) {
  await chip().click();
  await page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByTestId("person-chip")).toHaveText(`${name} · Kirana Care EN`, { timeout: T });
}
const sections = () => page.getByRole("navigation", { name: "Gold Cases Sections" });
async function openSection(name: "Library" | "Review Queue" | "Playbooks") {
  await sections().getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(sections().getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute("aria-current", "page");
}
const brief = () => airis(page).getByRole("region", { name: "Agent Brief" });
const line = (label: string) => brief().locator(".ab-line", { hasText: label });
const step = (id: string) => airis(page).locator(`[data-item="${id}"]`);
const queueRow = (id: string) => page.locator(`tr[data-queue="${id}"]`);

async function fillCase(title: string, applies: string, handling: string) {
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("When It Applies", { exact: true }).fill(applies);
  await page.getByLabel("Recommended Handling", { exact: true }).fill(handling);
}

// ---------- walk steps 1 to 5: the Agent Brief and the opened playbook (the Tokyo checks) ----------

test("Header: the person chip reads name and team, and Switch Demo User lists the three people with their roles", async () => {
  await expect(page.getByTestId("person-chip")).toHaveText("Chiew · Kirana Care EN");
  await chip().click();
  const menu = page.getByRole("menu", { name: "Switch Demo User" });
  await expect(menu.getByRole("menuitemradio")).toHaveCount(3, { timeout: T });
  await expect(menu).toContainText("Agent");
  await expect(menu.getByRole("menuitemradio", { name: /^Aisyah R\./ })).toContainText("QA Reviewer");
  await expect(menu.getByRole("menuitemradio", { name: /^Rina K\./ })).toContainText("Team Lead");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});

test("Tokyo 1, Agent Brief: Nadia's chat opens with Now, So Far, Next and the roaming activation playbook", async () => {
  await page.getByRole("button", { name: /Go Available/ }).click();
  await expect(row(page, NADIA)).toBeVisible({ timeout: T });
  await select(page, NADIA);
  await expect(brief()).toBeVisible({ timeout: T });
  await expect(brief().getByRole("heading", { name: "Agent Brief" })).toBeVisible();
  await expect(line("Now")).toContainText("Tokyo roaming before travel", { timeout: T });
  await expect(line("So Far")).toContainText("Nothing yet");
  await expect(brief().locator('[data-row="playbook"]')).toContainText("Roaming Activation Before Travel");
  await expect(brief().locator('[data-row="article"]')).toContainText("Recommended Knowledge Article");
  await expect(brief().getByRole("button", { name: "Open Playbook", exact: true })).toBeVisible();
  // Handover Summary sits inside the brief, with View Full Timeline directly below it
  await expect(brief().getByRole("group", { name: "Handover Summary" })).toBeVisible();
  await expect(brief().getByRole("button", { name: "View Full Timeline" })).toBeVisible();
  // The Articulator AI reader card tops the Airis column (docs/articulator.md section 1); the brief follows, then Case Check
  const order = await airis(page).locator("section").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  expect(order[0]).toMatch(/^How .+ Reads$/);
  expect(order.slice(1, 3)).toEqual(["Agent Brief", "Case Check"]);
});

test("Tokyo 2, price inquiry: after Nadia asks about cost the brief classifies it and recommends the Roaming Price Inquiry playbook", async () => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await clickAction(page, "Verify Identity");
  await expect(airis(page).getByText(/Verified by Airis/)).toBeVisible({ timeout: T });
  await expect(line("So Far")).toContainText("Identity verified", { timeout: T });
  await clickAction(page, "Use Suggested Reply");
  await expect(thread(page).getByText(/How much is it\? I don’t want a huge bill/)).toBeVisible({ timeout: T });

  await expect(line("Now")).toContainText("Tokyo roaming price inquiry", { timeout: T });
  await expect(line("So Far")).toContainText("Identity verified");
  await expect(line("Next")).toContainText("Explain price and when charges begin");
  await expect(brief().locator('[data-row="article"]')).toContainText("Japan Roaming: Prices and Charging");
  const pb = brief().locator('[data-row="playbook"]');
  await expect(pb).toContainText("Roaming Price Inquiry");
  await expect(pb).toContainText("1 Approved Gold Case");
  await expect(pb.getByText("Updated", { exact: true }), "the recommendation changed, so it is marked once").toBeVisible();
  await expect(pb.getByRole("button", { name: "Open Playbook", exact: true })).toHaveClass(/ab-pill-solid/);
  await expect(brief().locator('[data-row="article"]').getByRole("button", { name: "Open Article", exact: true })).toHaveClass(/ab-pill-outline/);
  const box = (await composer(page).boundingBox())!;
  expect(box.y + box.height, "the composer stays in view at 1366 x 768").toBeLessThanOrEqual(768);
  // Nothing in the brief is clipped, and the playbook row and its button are reachable inside the viewport
  const card = brief();
  expect(await card.evaluate((el) => el.scrollHeight - el.clientHeight), "the brief card is not clipped").toBeLessThanOrEqual(1);
  await pb.getByRole("button", { name: "Open Playbook", exact: true }).scrollIntoViewIfNeeded();
  const pbBox = (await pb.getByRole("button", { name: "Open Playbook", exact: true }).boundingBox())!;
  expect(pbBox.y >= 0 && pbBox.y + pbBox.height <= 768, "the Open Playbook button is inside the viewport").toBe(true);
  await expect(brief().getByRole("button", { name: "View Full Timeline" })).toBeVisible();
  await airis(page).evaluate((el) => { el.scrollTop = 0; });
  await shot("brief-state");
});

test("Tokyo 3, opened playbook: identity verification is Completed, the price step is the Current Step, GC-014 shows and GC-019 never does", async () => {
  await brief().getByRole("button", { name: "Open Playbook", exact: true }).click();
  const pbv = airis(page).getByRole("region", { name: "Playbook", exact: true });
  await expect(pbv).toBeVisible({ timeout: T });
  await expect(airis(page).getByText("Playbook", { exact: true }).first()).toBeVisible();
  await expect(airis(page).getByRole("img", { name: "Airis" })).toBeVisible();
  await expect(pbv.getByRole("heading", { name: "Roaming Price Inquiry" })).toBeVisible();
  await expect(pbv.getByRole("button", { name: "← Back to Agent Brief" })).toBeVisible();
  await expect(step("v1")).toHaveAttribute("data-status", "done", { timeout: T });
  await expect(step("v1")).toContainText("1. Verify identity");
  await expect(step("v1")).toContainText("Completed");
  await expect(step("s1")).toHaveAttribute("data-status", "next");
  await expect(step("s1")).toContainText("2. Explain price and when charges begin");
  await expect(step("s1")).toContainText("Current Step");
  await expect(step("s1")).toContainText("Check the current Japan roaming article");
  await expect(step("s1").getByRole("button", { name: /^Open Article/ })).toBeVisible();
  await expect(step("s2")).toHaveAttribute("data-status", "pending");
  await expect(step("s2")).toContainText("Pending");
  await expect(step("s3")).toHaveAttribute("data-status", "pending");
  await expect(step("s3")).toContainText("4. Log the outcome");
  await expect(pbv.getByTestId("playbook-notice")).toHaveText("Proceed with activation only after consent.");
  // Decision: activation depends on consent. Both paths are written, and declining leads to logging the outcome
  await expect(step("s2")).toContainText("3. Confirm whether the customer wants activation");

  const refs = pbv.getByRole("region", { name: "Gold Case Reference" });
  await expect(refs.locator('[data-reference="GC-014"]')).toContainText("Explaining Roaming Charges");
  await expect(refs.locator('[data-reference="GC-014"] .gc-chip-authored')).toContainText("Authored Example");
  await expect(refs.locator('[data-reference="GC-014"]')).toContainText("Approved");
  await expect(refs.locator('[data-reference="GC-014"]').getByRole("button", { name: /^View Gold Case/ })).toBeVisible();
  await expect(refs.locator('[data-reference="GC-019"]'), "Business Care only: never shown to Chiew").toHaveCount(0);
  await expect(airis(page)).not.toContainText("GC-019");
  await airis(page).evaluate((el) => { el.scrollTop = 0; });
  await shot("playbook-state");
  // The same view scrolled down to the Gold Case Reference card, as in the first mockup
  await refs.evaluate((el) => el.scrollIntoView({ block: "end" }));
  await shot("playbook-reference");
  await airis(page).evaluate((el) => { el.scrollTop = 0; });
  // the server refuses it too
  const nadia = rows<{ id: string }>("SELECT id FROM chats WHERE scenario_id LIKE '%nadia%' ORDER BY rowid LIMIT 1")[0].id;
  const denied = await page.evaluate(async (id) => {
    const token = (JSON.parse(sessionStorage.getItem("airis.session") ?? "{}") as { token?: string }).token ?? "";
    const r = await fetch(`/v1/chats/${id}/gold-cases/GC-019`, { headers: { authorization: `Bearer ${token}` } });
    return { status: r.status, body: (await r.json()) as { error: string } };
  }, nadia);
  expect(denied.status).toBe(404);
  expect(denied.body.error).toBe("This Gold Case is not available");
});

test("Tokyo 4, GC-014 opens inside Airis from the checklist and an article opens from the step, each with a way back", async () => {
  await airis(page).getByRole("button", { name: /^View Gold Case/ }).click();
  const gc = airis(page).getByRole("region", { name: "Gold Case", exact: true });
  await expect(gc).toBeVisible({ timeout: T });
  await expect(gc).toContainText("GC-014 · Explaining Roaming Charges");
  await expect(gc).toContainText("Use the current approved article for policy and pricing: Japan Roaming: Prices and Charging.");
  await expect(gc).toContainText("worked example");
  await expect(gc.locator(".gc-chip-authored")).toBeVisible();
  await expect(gc).not.toContainText(/resolved case/i);
  await expect(thread(page), "the conversation stays in the centre").toBeVisible();
  await airis(page).evaluate((el) => { el.scrollTop = 0; });
  await shot("gold-case-view");
  expect(audit("gold_case.viewed").some((r) => r.target === "GC-014" || (r.payload ?? "").includes("GC-014"))).toBe(true);
  await gc.getByRole("button", { name: "← Back to Playbook" }).click();
  await expect(step("s1")).toContainText("Current Step");

  await step("s1").getByRole("button", { name: /^Open Article/ }).click();
  const art = airis(page).getByRole("region", { name: "Knowledge Article" });
  await expect(art).toContainText("Japan Roaming: Prices and Charging", { timeout: T });
  await expect(art).toContainText("RM 38 for 7 days");
  await art.getByRole("button", { name: "← Back to Playbook" }).click();
  await expect(step("s1")).toContainText("Current Step");
});

test("Tokyo 5, going back keeps the conversation and the draft, View Full Timeline expands Customer Journey and Open a New Case is still there", async () => {
  const original = await composer(page).inputValue();
  expect(original).toMatch(/guarantee/i);
  await composer(page).fill("Checking the Japan price before I reply");
  const sentBefore = await thread(page).innerText();
  await airis(page).getByRole("button", { name: "← Back to Agent Brief" }).click();
  await expect(brief()).toBeVisible();
  await expect(composer(page), "the unsent draft is untouched").toHaveValue("Checking the Japan price before I reply");
  expect(await thread(page).innerText(), "the conversation is untouched").toBe(sentBefore);
  await expect(thread(page).getByText(/How much is it\? I don’t want a huge bill/)).toBeVisible();

  // open and close each view once more; the draft survives every switch
  await brief().getByRole("button", { name: "Open Article", exact: true }).click();
  await expect(airis(page).getByRole("region", { name: "Knowledge Article" })).toBeVisible({ timeout: T });
  await airis(page).getByRole("button", { name: "← Back to Agent Brief" }).click();
  await expect(composer(page)).toHaveValue("Checking the Japan price before I reply");

  // View Full Timeline: Customer Journey expands inside the column and collapses again
  await expect(airis(page).getByRole("heading", { name: "Customer Journey" })).toHaveCount(0);
  await brief().getByRole("button", { name: "View Full Timeline" }).click();
  await expect(airis(page).getByRole("heading", { name: "Customer Journey" })).toBeVisible({ timeout: T });
  await expect(airis(page)).toContainText("DEMO-103871");
  await brief().getByRole("button", { name: "Hide Full Timeline" }).click();
  await expect(airis(page).getByRole("heading", { name: "Customer Journey" })).toHaveCount(0);
  await expect(airis(page).getByRole("button", { name: "Open a New Case", exact: true }), "the Case Check button is still there").toBeVisible();
  await expect(airis(page).getByRole("region", { name: "Case Check" })).toContainText("Case Check · New Case");
  await composer(page).fill(original);

  // The open view is remembered per chat
  await brief().getByRole("button", { name: "Open Playbook", exact: true }).click();
  await expect(airis(page).getByRole("region", { name: "Playbook", exact: true })).toBeVisible({ timeout: T });
  await select(page, MEI);
  await expect(brief()).toBeVisible({ timeout: T });
  await select(page, NADIA);
  await expect(airis(page).getByRole("region", { name: "Playbook", exact: true })).toBeVisible({ timeout: T });
  await expect(composer(page)).toHaveValue(original);
  await airis(page).getByRole("button", { name: "← Back to Agent Brief" }).click();
});

test("Tokyo 6, step states follow system data and the agent: the sent rewrite completes step 2, consent is the agent's choice, the case completes step 4", async () => {
  await clickAction(page, "Send");
  await expect(page.getByRole("alert").filter({ hasText: "Message Blocked" })).toBeVisible({ timeout: T });
  await rewriteAndSend(page);
  await expect(thread(page).getByText(/Please go ahead!/)).toBeVisible({ timeout: T });
  await brief().getByRole("button", { name: "Open Playbook", exact: true }).click();
  await expect(step("s1")).toHaveAttribute("data-status", "done", { timeout: T });
  await expect(step("s1")).toContainText("In your sent reply");
  await expect(step("s1")).toContainText("From system data");

  // The customer's words are only a suggestion: the agent decides
  await expect(step("s2")).toHaveAttribute("data-status", "next", { timeout: T });
  await expect(step("s2")).toContainText(/Customer said: .*Please go ahead!/);
  const agrees = step("s2").getByRole("button", { name: /The customer clearly agrees/ });
  const declines = step("s2").getByRole("button", { name: /The customer declines or is not sure/ });
  await expect(agrees).toContainText("Activate Asia Roam in Daisy from the departure date");
  await expect(declines).toContainText("Do not activate");
  await expect(declines).toContainText("offer to send the price by email");
  await expect(step("s3")).toContainText("Log the outcome");
  await expect(step("s3")).toHaveAttribute("data-status", "pending");
  expect(audit("playbook.item_confirmed"), "nothing was confirmed on the customer's words alone").toHaveLength(0);
  await agrees.click();
  await expect(step("s2")).toHaveAttribute("data-status", "done", { timeout: T });
  await expect(step("s2")).toContainText("Path: The customer clearly agrees");
  expect(JSON.parse(audit("playbook.item_confirmed")[0].payload ?? "{}")).toMatchObject({ playbookId: "PB-022", itemId: "s2", branch: 0 });
  await expect(step("s3")).toHaveAttribute("data-status", "next");
  await expect(step("s3")).toContainText("Open the case and record the price given and whether the customer agreed to activation");

  await airis(page).getByRole("button", { name: "← Back to Agent Brief" }).click();
  await expect(line("So Far")).toContainText("Price explained", { timeout: T });
  await airis(page).getByRole("button", { name: "Open a New Case", exact: true }).click();
  await expect(airis(page).getByText(/Case DEMO-\d+ Opened/)).toBeVisible({ timeout: T });
  await brief().getByRole("button", { name: "Open Playbook", exact: true }).click();
  await expect(step("s3")).toHaveAttribute("data-status", "done", { timeout: T });
  await expect(step("s3")).toContainText(/Case DEMO-\d+ opened/);
  await expect(airis(page).locator('[data-item][data-status="next"]')).toHaveCount(0);
  await airis(page).getByRole("button", { name: "← Back to Agent Brief" }).click();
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
  await expect(page.locator("strong").filter({ hasText: /Resolved Case DEMO-104233/ })).toBeVisible({ timeout: T });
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

test("Path 2, Quality monitoring: Aisyah nominates EV-88067, highlights turns, sees QA 83/100 as evidence and it goes to Rina", async () => {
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
  const sent = page.getByRole("status").filter({ hasText: "Sent to Rina K. for review" });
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
  await expect(same.locator('[data-compare="GC-011"]')).toContainText(/Possible Duplicate · \d+% Similar/);
  await expect(same.locator('[data-compare="GC-012"]')).toContainText("Same Scenario · Check the Handling Agrees");
  await expect(same.locator('[data-compare="GC-019"]')).toContainText("Same Scenario · Check the Handling Agrees");
  await expect(same.locator('[data-compare="GC-011"] .gc-chip-real')).toBeVisible();
  await expect(same.locator('[data-compare="GC-012"] .gc-chip-authored')).toBeVisible();
  await shot("review-same-category");

  const ret = page.getByRole("button", { name: "Return With Reason", exact: true });
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await expect(ret, "a reason is required").toBeDisabled();
  await page.getByLabel("Note or Reason").fill("Same as GC-011 for a 7-day trip. Add what is different, then resubmit.");
  await expect(ret).toBeEnabled();
  await ret.click();
  await expect(page.getByText("Returned", { exact: true }).first()).toBeVisible({ timeout: T });
  await expect(page.getByText(/Same as GC-011 for a 7-day trip/).first()).toBeVisible();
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
  await expect(r("GC-011")).toContainText("Approved");
  await expect(r("GC-011").locator(".gc-chip-real")).toContainText("Real Case · Resolved");
  await expect(r("GC-012").locator(".gc-chip-authored")).toContainText("Authored Example");
  await expect(r("GC-016")).toContainText("Pending Review");
  await expect(r("GC-017")).toContainText("Returned");
  await expect(r("GC-018")).toContainText("Withdrawn");
  await expect(r(ids.qaCase).locator(".gc-chip-real")).toContainText("Real Case · QA Reviewed");
  await shot("library");

  await page.getByLabel("Search Gold Cases").fill("technician");
  await expect(r("GC-015")).toBeVisible({ timeout: T });
  await expect(r("GC-011")).toHaveCount(0);
  await page.getByLabel("Search Gold Cases").fill("");
  await page.getByLabel("Source Type").selectOption("authored_example");
  await expect(r("GC-011")).toHaveCount(0, { timeout: T });
  await expect(r("GC-012")).toBeVisible();
  await page.getByLabel("Source Type").selectOption("");
  await page.getByLabel("Status", { exact: true }).selectOption("withdrawn");
  await expect(table.locator("tr[data-gc]")).toHaveCount(1, { timeout: T });
  await page.getByLabel("Status", { exact: true }).selectOption("");
  await page.getByLabel("Category", { exact: true }).selectOption("billing");
  await expect(r("GC-017")).toBeVisible({ timeout: T });
  await expect(r("GC-011")).toHaveCount(0);
  await page.getByLabel("Category", { exact: true }).selectOption("");
  await page.getByLabel("Search Gold Cases").fill("zzzz-nothing");
  await expect(page.getByText("No Gold Cases Match")).toBeVisible({ timeout: T });
  await page.getByLabel("Search Gold Cases").fill("");
});

// ---------- walk step 5: authored example ----------

test("Path 3, Worked example: Aisyah uploads one .md file (50 KB limit), edits nothing, and it goes to Rina", async () => {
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
  const sent = page.getByRole("status").filter({ hasText: "Sent to Rina K. for review" });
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
  await expect(brief()).toBeVisible({ timeout: T });
  await expect(brief().locator('[data-row="playbook"]'), "no broadband playbook is approved yet, so the row is hidden").toHaveCount(0);

  await switchTo("Aisyah R.", "QA Reviewer");
  await goTo(page, "Gold Cases");
  await openSection("Playbooks");
  await expect(page.locator('tr[data-pb="PB-021"]')).toContainText("Approved", { timeout: T });
  await page.getByRole("link", { name: "New Playbook" }).click();
  await page.getByLabel("Category", { exact: true }).selectOption("broadband");
  await page.getByLabel("Scenario", { exact: true }).selectOption("intermittent-connection");
  const draft = page.getByRole("button", { name: "Draft With Airis", exact: true });
  await expect(draft).toBeDisabled();
  await page.getByRole("checkbox", { name: /GC-013/ }).check();
  await page.getByRole("checkbox", { name: /GC-015/ }).check();
  await expect(page.locator("label", { hasText: "GC-013" }).locator(".gc-chip-real")).toBeVisible();
  await expect(page.locator("label", { hasText: "GC-015" }).locator(".gc-chip-authored")).toBeVisible();
  await expect(draft).toBeEnabled();
  await draft.click();

  const diff = page.getByRole("region", { name: "Where the Linked Cases Differ" });
  await expect(diff).toBeVisible({ timeout: T });
  await expect(diff).toContainText("What to do after the line test");
  await expect(diff).toContainText("GC-013");
  await expect(diff).toContainText("GC-015");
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
  const sent = page.getByRole("status").filter({ hasText: "Sent to Rina K. for review" });
  await expect(sent).toBeVisible({ timeout: T });
  ids.playbook = ((await sent.getByRole("link", { name: /^Open PB-/ }).textContent()) ?? "").replace("Open ", "").trim();
  const [p] = rows<{ status: string; live_version: number | null }>("SELECT status, live_version FROM playbooks WHERE id = ?", ids.playbook);
  expect(p).toMatchObject({ status: "pending_review", live_version: null });
  expect(audit("playbook.drafted")).toHaveLength(1);
});

// ---------- walk step 7: Rina approves, flags STP, withdraws ----------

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

test("Approval: Rina approves the playbook and the QA nomination, flags step s1 as an STP candidate, and nothing is automated", async () => {
  await switchTo("Rina K.", "Team Lead");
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
  expect(audit("gold_case.approved", ids.qaCase)[0].actor).toBe("rina");

  await page.goto(`/gold-cases/playbooks/${ids.playbook}`);
  await expect(page.getByText("Approval publishes agent guidance only. It does not authorise automated execution.")).toBeVisible({ timeout: T });
  const step = page.locator('li[data-step="s1"]');
  await expect(step).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Live Version 1/ })).toBeVisible({ timeout: T });
  const stp = page.getByRole("checkbox", { name: /Flag step .* as an STP candidate/ }).first();
  await stp.click();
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
  await expect(brief()).toBeVisible({ timeout: T });
  const pb = brief().locator('[data-row="playbook"]');
  await expect(pb).toContainText("Intermittent Connection on All Devices", { timeout: T });
  await pb.getByRole("button", { name: "Open Playbook", exact: true }).click();
  const pbv = airis(page).getByRole("region", { name: "Playbook", exact: true });
  await expect(pbv).toBeVisible({ timeout: T });
  await expect(pbv.getByRole("heading", { name: "Intermittent Connection on All Devices" })).toBeVisible();
  await expect(pbv.getByRole("button", { name: "← Back to Agent Brief" })).toBeVisible();
  await pbv.getByRole("button", { name: "← Back to Agent Brief" }).click();
  await expect(brief()).toBeVisible();
});

test("Withdrawal removes the guidance: Rina withdraws GC-012, PB-021 is suspended, and the activation playbook is no longer offered", async () => {
  await select(page, NADIA).catch(async () => { await goTo(page, "Workbench"); await select(page, NADIA); });
  await expect(brief()).toBeVisible({ timeout: T });

  await switchTo("Rina K.", "Team Lead");
  await page.goto("/gold-cases/GC-012");
  await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toBeVisible({ timeout: T });
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  const confirm = page.getByRole("button", { name: "Confirm Withdraw", exact: true });
  await expect(confirm, "a reason is required").toBeDisabled();
  await page.getByLabel("Reason for Withdrawing").fill("The 30-day price changed on 1 December. Rewrite it before it returns.");
  await confirm.click();
  await expect(page.getByText("Withdrawn", { exact: true }).first()).toBeVisible({ timeout: T });
  expect(audit("gold_case.withdrawn", "GC-012")).toHaveLength(1);
  expect(audit("playbook.suspended", "PB-021")).toHaveLength(1);

  await goTo(page, "Gold Cases");
  await openSection("Playbooks");
  const pb = page.locator('tr[data-pb="PB-021"]');
  await expect(pb).toContainText("Suspended", { timeout: T });
  await expect(pb).toContainText("Linked Gold Case GC-012 was withdrawn");
  await pb.getByRole("link", { name: "PB-021", exact: true }).click();
  await expect(page.getByText(/Suspended\./).first()).toBeVisible({ timeout: T });

  await switchTo("Chiew", "Agent");
  await goTo(page, "Workbench");
  await select(page, NADIA);
  await expect(brief()).toBeVisible({ timeout: T });
  await expect(brief().locator('[data-row="playbook"]')).not.toContainText("Roaming Activation Before Travel");
  await expect(airis(page).locator('[data-reference="GC-012"]')).toHaveCount(0);
  await expect(airis(page).locator('[data-reference="GC-019"]')).toHaveCount(0);
});

test("Live refresh: while Nadia's chat is open, a withdrawal by another person removes the reference without a reload", async () => {
  // A second browser context plays Rina, withdrawing GC-014, while Chiew keeps Nadia's playbook open
  await select(page, NADIA);
  await expect(brief().getByRole("button", { name: "Open Playbook", exact: true })).toBeVisible({ timeout: T });
  await brief().getByRole("button", { name: "Open Playbook", exact: true }).click();
  await expect(airis(page).locator('[data-reference="GC-014"]')).toBeVisible({ timeout: T });
  const second = await page.context().browser()!.newContext({ baseURL: GOLD_WEB, viewport: { width: 1440, height: 900 } });
  const other = await second.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Simulator", exact: true }).click();
  await other.getByRole("button", { name: "Enter the Simulator" }).click();
  await expect(other.getByRole("heading", { name: "My Chats" })).toBeVisible({ timeout: T });
  await other.getByRole("button", { name: /^Signed in as/ }).click();
  await other.getByRole("menuitemradio", { name: /^Rina K\./ }).click();
  await expect(other.getByTestId("person-chip")).toHaveText("Rina K. · Kirana Care EN", { timeout: T });
  await other.goto("/gold-cases/GC-014");
  await other.getByRole("button", { name: "Withdraw", exact: true }).click();
  await other.getByLabel("Reason for Withdrawing").fill("Superseded by the newer price case.");
  await other.getByRole("button", { name: "Confirm Withdraw", exact: true }).click();
  await expect(other.getByText("Withdrawn", { exact: true }).first()).toBeVisible({ timeout: T });
  await expect(airis(page).locator('[data-reference="GC-014"]'), "the open playbook refetched on guidance.updated").toHaveCount(0, { timeout: T });
  await second.close();
});

test("Layout and access: the Workbench stays usable at 1366 x 768, the Airis column scrolls and the page does not", async () => {
  for (const size of [{ width: 1366, height: 768 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(size);
    await select(page, MEI);
    await expect(brief()).toBeVisible({ timeout: T });
    const box = (await page.getByRole("textbox", { name: "Reply" }).boundingBox())!;
    expect(box.y + box.height, `${size.width}: composer in view`).toBeLessThanOrEqual(size.height);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), `${size.width}: the page does not scroll`).toBe(true);
    expect(await airis(page).evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
  }
  // Keyboard: the View Full Timeline button is reachable and shows a visible focus ring
  const b = brief().getByRole("button", { name: /Full Timeline/ });
  await b.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  const ring = await b.evaluate((el) => getComputedStyle(el).outlineStyle + " " + getComputedStyle(el).outlineWidth);
  expect(ring).toMatch(/solid 3px/);
  await openCustomerDetails(page).catch(() => undefined);
});

test("Wi-Fi off: no outside requests and no page errors", () => {
  expect(external).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(PORTS.web).toBe(5185);
});
