import { expect, test, type Locator, type Page } from "@playwright/test";
import { T, auditRows, dbRows, goTo, openApp, shot, signIn, text, type App } from "./helpers";

/**
 * Quality and ROI. Rows: AI spend and ROI, Post-call voice evaluation, QA calibration and coaching.
 * The figures are the November simulated month plus the ai_usage rows the earlier specs created.
 */
let app: App;
let page: Page;

test.beforeAll(async ({ browser }) => {
  app = await openApp(browser);
  page = app.page;
  await signIn(page);
  await goTo(page, "Quality and ROI");
  await expect(page.getByRole("heading", { name: "AI Spend This Month" })).toBeVisible({ timeout: T });
});
test.afterAll(async () => { await app.ctx.close(); });

const tab = (name: string) => page.getByRole("tab", { name, exact: true });
const table = (heading: string) => page.locator("section", { has: page.getByRole("heading", { name: heading, exact: true }) }).locator("table").first();
async function cells(t: Locator): Promise<string[][]> {
  const out: string[][] = [];
  for (const tr of await t.locator("tbody tr").all()) out.push((await tr.locator("td").allTextContents()).map((c) => c.replace(/\s+/g, " ").trim()));
  return out;
}
const num = (s: string) => Number(s.replace(/[^0-9.]/g, ""));
const rm = (n: number, d = 0) => n.toLocaleString("en-MY", { minimumFractionDigits: d, maximumFractionDigits: d });

test("AI spend and ROI: changing QA cost per person recalculates cost per evaluation from the ai_usage totals", async () => {
  const spend = table("AI Spend This Month");
  const biz = table("Business Case on Your Baseline");
  const input = page.getByLabel("QA Cost per Person per Month");
  const bizRow = async (measure: string) => (await cells(biz)).find((r) => r[0] === measure)!;

  // Baseline: RM 4,500 per person
  await expect(input).toHaveValue("4500");
  await expect(spend.locator("tr", { hasText: "Total AI Cost" })).toBeVisible();
  await expect(biz.locator("tr", { hasText: "Cost per evaluation" })).toBeVisible();
  await expect.poll(async () => (await cells(spend)).find((r) => r[0] === "Total AI Cost")?.length).toBe(3);
  const spendRows = await cells(spend);
  const total = spendRows.find((r) => r[0] === "Total AI Cost")!;
  const aiCost = num(total[2]);
  const evaluations = num(total[1]);
  const lines = spendRows.filter((r) => r[0] !== "Total AI Cost").reduce((a, r) => a + num(r[2]), 0);
  expect(aiCost, "the total is the sum of the cost lines").toBe(lines);
  expect(aiCost).toBeGreaterThanOrEqual(14_990);
  // the live ai_usage rows from this run are part of the month (Nadia's survey insight was a model call)
  const live = dbRows<{ n: number; cost: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(cost_rm), 0) AS cost FROM ai_usage WHERE at >= (SELECT MIN(created_at) FROM chats)")[0];
  expect(live.n, "this run wrote ai_usage rows").toBeGreaterThan(0);
  expect(Math.round(aiCost)).toBe(Math.round(14_990 + live.cost));
  expect(await bizRow("Cost per evaluation")).toEqual(["Cost per evaluation", "RM 33.75", `RM ${(Math.round(((5 * 4500 + aiCost) / evaluations) * 100) / 100).toFixed(2)}`]);
  await shot(page, "13-roi-4500");

  const expected = (q: number) => ({
    manualMonthly: `RM ${rm(30 * q)}`,
    manualPer: `RM ${(Math.round(((30 * q) / 4000) * 100) / 100).toFixed(2)}`,
    withMonthly: `RM ${rm(5 * q + aiCost)}`,
    withPer: `RM ${(Math.round(((5 * q + aiCost) / evaluations) * 100) / 100).toFixed(2)}`,
  });

  // The stepper: +RM 500
  await page.getByRole("button", { name: "Raise by RM 500" }).click();
  await expect(input).toHaveValue("5000");
  let e = expected(5000);
  await expect.poll(async () => (await bizRow("Cost per evaluation"))[1], { timeout: T }).toBe(e.manualPer);
  expect((await bizRow("Cost per evaluation"))[2]).toBe(e.withPer);
  expect((await bizRow("Monthly cost (QA staff + AI)")).slice(1)).toEqual([e.manualMonthly, e.withMonthly]);

  // The judges' own figure, typed
  await input.fill("12000");
  e = expected(12000);
  await expect.poll(async () => (await bizRow("Cost per evaluation"))[1], { timeout: T }).toBe(e.manualPer);
  expect(e.manualPer).toBe("RM 90.00");
  expect((await bizRow("Cost per evaluation"))[2]).toBe(e.withPer);
  expect((await bizRow("Monthly cost (QA staff + AI)")).slice(1)).toEqual([e.manualMonthly, e.withMonthly]);
  // The AI spend table does not move when only the QA cost changes
  expect((await cells(spend)).find((r) => r[0] === "Total AI Cost")![2]).toBe(total[2]);
  await shot(page, "13-roi-12000");

  // Back to the starting value
  await input.fill("4500");
  await expect.poll(async () => (await bizRow("Cost per evaluation"))[1], { timeout: T }).toBe("RM 33.75");
});

test("Post-call voice evaluation: each criterion on Kumar's call highlights its transcript lines; score 83 of 100", async () => {
  await tab("Post-Call Voice Evaluation").click();
  await expect(page.getByRole("heading", { name: /Call Transcript · Kumar R\./ })).toBeVisible({ timeout: T });
  await expect(page.getByLabel("83 of 100")).toHaveText("83 / 100");
  await expect(page.getByText(/Voice · 28 Nov, 1:58 pm · 6:04 · Agent Hafiz · Ticket DEMO-103154/)).toBeVisible();

  const evidence: [string, string, number[]][] = [
    ["Greeting and Identification", "Met", [0]],
    ["Identity Verification", "Met", [2, 3]],
    ["Diagnosis", "Met", [4, 5]],
    ["Resolution", "Met", [6]],
    ["Commitments Kept", "Not Met", [7]],
    ["Courtesy and Empathy", "Met", [1, 8]],
  ];
  const lines = page.locator("[data-line]");
  await expect(lines).toHaveCount(9);
  const hot = async () => (await lines.evaluateAll((els) => els.filter((e) => e.getAttribute("data-hot") === "true").map((e) => Number((e.getAttribute("data-line") ?? "").slice(1)))));

  // It opens on the first criterion that was not met
  await expect(page.getByRole("button", { name: /Commitments Kept/ })).toHaveAttribute("aria-pressed", "true");
  for (const [name, result, ids] of evidence) {
    const btn = page.getByRole("button", { name: new RegExp(`^${name}`) });
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(btn).toContainText(result);
    expect(await hot(), `lines for ${name}`).toEqual(ids);
    for (const id of ids) {
      const line = page.locator(`[data-line="L${id}"]`);
      const bg = await line.evaluate((e) => getComputedStyle(e).backgroundColor);
      expect(bg, `L${id} is tinted`).not.toBe("rgba(0, 0, 0, 0)");
    }
    if (name === "Commitments Kept") {
      await expect(page.locator('[data-line="L7"]')).toContainText("I will call you back by 5 pm today to confirm it is stable.");
      await shot(page, "14-voice-commitments");
    }
  }
});

test("QA calibration and coaching: override EV-88302, uphold EV-88317, counts change, rubric proposal and coaching item are created", async () => {
  await tab("QA Calibration and Coaching").click();
  await expect(page.getByRole("heading", { name: "Human Review Queue" })).toBeVisible({ timeout: T });
  const tiles = page.getByLabel("Calibration");
  const tile = async (label: string) => num(await text(tiles.locator(".tile", { hasText: label }).locator("strong")));
  const pending = page.locator("section", { has: page.getByRole("heading", { name: "Human Review Queue" }) }).getByText(/\d+ Pending/);
  const change = (label: string) => page.locator(".q-change", { hasText: label });
  const before = { reviewed: await tile("Human-Reviewed Cases"), overrides: await tile("Overrides"), coaching: await tile("Coaching Items Created") };
  const rubricBefore = await text(change("Rubric"));
  await expect(pending).toHaveText("3 Pending");
  const reviewsBefore = auditRows("review.overridden").length + auditRows("review.upheld").length;
  await shot(page, "15-cal-before");

  // Override EV-88302
  const r302 = page.locator('[data-review="EV-88302"]');
  await r302.getByRole("button", { name: /^Override: Verified by OTP/ }).click();
  await expect(r302.getByRole("status")).toContainText("Overridden: Verification was done by one-time PIN", { timeout: T });
  await expect(r302.getByRole("status")).toContainText("Rubric Proposal Created · QA-Voice v2.8");
  await expect(r302.getByRole("button")).toHaveCount(0);
  // Uphold EV-88317
  const r317 = page.locator('[data-review="EV-88317"]');
  await r317.getByRole("button", { name: "Uphold Finding" }).click();
  await expect(r317.getByRole("status")).toContainText("Coaching item created for Daniel", { timeout: T });
  await expect(r317.getByRole("status")).toContainText(/Coaching Item Created · Daniel/);
  await expect(r317.getByRole("button")).toHaveCount(0);

  // Counts change: two cases reviewed, one override, one coaching item, one rubric proposal, queue 3 to 1
  await expect(pending).toHaveText("1 Pending");
  await expect.poll(() => tile("Human-Reviewed Cases")).toBe(before.reviewed + 2);
  expect(await tile("Overrides")).toBe(before.overrides + 1);
  expect(await tile("Coaching Items Created")).toBe(before.coaching + 1);
  const rubricAfter = await text(change("Rubric"));
  expect(rubricAfter).not.toBe(rubricBefore);
  expect(num(rubricAfter.match(/(\d+) changes proposed/)![1])).toBe(num(rubricBefore.match(/(\d+) changes proposed/)![1]) + 1);
  await shot(page, "16-cal-after");

  // Reviews and follow-ups are stored and audited
  const reviews = dbRows<{ evaluation_id: string; outcome: string; reason: string | null }>("SELECT evaluation_id, outcome, reason FROM reviews WHERE evaluation_id IN ('EV-88302','EV-88317') ORDER BY evaluation_id");
  expect(reviews.map((r) => `${r.evaluation_id}:${r.outcome}`)).toEqual(["EV-88302:overridden", "EV-88317:upheld"]);
  const rubricChange = dbRows<{ rubric_change: string | null }>("SELECT rubric_change FROM reviews WHERE evaluation_id = 'EV-88302'")[0].rubric_change;
  expect(rubricChange).toContain("QA-Voice v2.8");
  const follow = dbRows<{ evaluation_id: string; kind: string; text: string }>("SELECT evaluation_id, kind, text FROM review_followups WHERE evaluation_id IN ('EV-88302','EV-88317') ORDER BY evaluation_id");
  expect(follow.map((f) => `${f.evaluation_id}:${f.kind}`)).toEqual(["EV-88302:rubric_proposal", "EV-88317:coaching"]);
  expect(follow[1].text).toContain("Daniel");
  expect(auditRows("review.overridden", "EV-88302")).toHaveLength(1);
  expect(auditRows("review.upheld", "EV-88317")).toHaveLength(1);
  expect(auditRows("review.overridden").length + auditRows("review.upheld").length).toBe(reviewsBefore + 2);
});

test("Wi-Fi off: the browser asked only this machine, with no page errors", () => {
  expect(app.external).toEqual([]);
  expect(app.pageErrors).toEqual([]);
});
