import { expect, test, type Page } from "@playwright/test";
import { T, auditRows, dbRows, goTo, mailbox, openApp, shot, signIn, text, type App } from "./helpers";

/**
 * Caira Survey Insights, after the Workbench spec has closed Nadia (resolved), Mei Ling (case open) and Jason (case open).
 * Rows: Survey-triggered evaluation with Caira, Auditable rationale and escalation, Human approval for high risk.
 */
let app: App;
let page: Page;

test.beforeAll(async ({ browser }) => {
  app = await openApp(browser);
  page = app.page;
  await signIn(page);
  await goTo(page, "Caira Survey Insights");
  await expect(page.getByRole("navigation", { name: "Survey mailbox" })).toBeVisible({ timeout: T });
});
test.afterAll(async () => { await app.ctx.close(); });

const mailRows = () => page.getByRole("navigation", { name: "Survey mailbox" }).getByRole("button");
const mailRow = (re: RegExp) => mailRows().filter({ hasText: re });
const detail = () => page.getByRole("main");
const insight = () => page.getByRole("complementary", { name: "Caira insight" });
const card = (title: string | RegExp) => insight().locator("section", { has: page.getByRole("heading", { name: title }) });

test("Survey-triggered evaluation: closing Nadia sends the email; Mei Ling and Jason are held while their cases are open", async () => {
  // Email in Mailpit (the survey email for Nadia's case, nothing for the two open cases)
  await expect.poll(async () => (await mailbox()).map((m) => m.Subject), { timeout: T }).toContain("How did we do? (Case DEMO-104233)");
  const subjects = (await mailbox()).map((m) => m.Subject).join("\n");
  expect(subjects).not.toContain("DEMO-103655");
  expect(subjects).not.toContain("DEMO-103402");

  // Nadia's survey is sent; the two open cases are held
  await mailRow(/Nadia/).first().click();
  await expect(detail().getByRole("heading", { name: /Nadia A\. · DEMO-104233/ })).toBeVisible();
  await expect(detail().getByText(/Survey email · Sent/)).toBeVisible();
  await expect(detail().getByText(/Subject: How did we do\? \(Case DEMO-104233\)/)).toBeVisible();

  const mei = mailRow(/reopened/);
  await expect(mei).toContainText("Held");
  await mei.click();
  await expect(detail().getByText(/Held\. The case is open until the technician confirms the fix/)).toBeVisible();
  await expect(card("Survey Held")).toBeVisible();

  const jason = mailRow(/Jason/);
  await expect(jason).toContainText("Held");
  await jason.click();
  await expect(detail().getByText(/Held\. The case is open until the SIM is delivered/)).toBeVisible();
  const held = dbRows<{ id: string; status: string }>("SELECT id, status FROM surveys WHERE id IN ('S-2044','S-2045') ORDER BY id");
  expect(held.map((s) => s.status)).toEqual(["held", "held"]);
  expect(auditRows("survey.held").length).toBeGreaterThanOrEqual(2);
  expect(auditRows("survey.sent").length).toBeGreaterThanOrEqual(1);
});

test("Survey-triggered evaluation: Read Mailbox reads Nadia's reply and creates the insight", async () => {
  const read = page.getByRole("button", { name: "Read Mailbox", exact: true });
  await expect(read, "Nadia's survey reply is waiting in the mailbox").toBeEnabled({ timeout: T });
  await read.click();
  const result = page.getByRole("status", { name: "What the Mailbox Read Found" });
  await expect(result).toContainText("Nadia A. · DEMO-104233 · Score 5", { timeout: T });
  await expect(result).toContainText(/Insight created for S-2041/);
  await expect(result).toContainText(/Unread before 1 · After 0/);
  await expect(result).toContainText(/No evaluation started/);
  await shot(page, "08-mailbox-read");

  // The reply and insight show on the survey
  await expect(detail().getByText(/Customer reply · /)).toBeVisible();
  await expect(detail().getByText(/Quick and clear\. I liked that the price was explained/)).toBeVisible();
  await expect(card("Score and Sentiment")).toContainText(/Score: 5 of 5\s*Sentiment: Positive/);
  await expect(card("Themes")).toContainText("Clear pricing · Fast resolution");
  await expect(card("Airis Evaluation")).toContainText("Airis starts an evaluation when the score is 3 or below");

  // Database and mailbox agree
  const [s] = dbRows<{ status: string; score: number; sentiment: string }>("SELECT status, score, sentiment FROM surveys WHERE id = 'S-2041'");
  expect(s).toMatchObject({ status: "replied", score: 5, sentiment: "Positive" });
  expect(auditRows("survey.reply_read").length).toBe(1);
  expect(auditRows("insight.created").length).toBe(1);
  expect((await mailbox()).filter((m) => !m.Read && m.From.Address !== "caira-survey@kirana.demo"), "no customer reply is left unread").toHaveLength(0);
  // A second read has nothing left to read
  await expect(page.getByRole("button", { name: "Mailbox Read", exact: true })).toBeDisabled();
  // Mei Ling and Jason stay held
  await expect(mailRow(/reopened/)).toContainText("Held");
  await expect(mailRow(/Jason/)).toContainText("Held");
});

test("Auditable rationale and escalation: Farid's evaluation shows evidence, rubric and model versions, and the human reviewer route", async () => {
  await mailRow(/Farid/).click();
  await expect(detail().getByRole("heading", { name: /Farid H\. · DEMO-103388/ })).toBeVisible();
  await expect(card(/Airis Evaluation Triggered/)).toContainText("EV-88140");
  await expect(card(/Airis Evaluation Triggered/)).toContainText("Service Defect (Process)");
  await expect(card("Evidence")).toContainText("Ticket DEMO-103388: unassigned from 27 Nov to 29 Nov.");
  await expect(card("Evidence")).toContainText("29 Nov chat: customer repeats the full dispute.");
  const audit = card("Audit Record");
  await expect(audit).toContainText("Rubric: QA-Digital v3.2");
  await expect(audit).toContainText("Models: airis-distilled v1.4, then airis-reference v2.1");
  const conf = card("Confidence and Escalation");
  await expect(conf).toContainText("Distilled model: 0.58, below the 0.80 threshold");
  await expect(conf).toContainText("Escalated to the reference model: 0.71, still below threshold");
  await expect(conf).toContainText("Escalated to Human Reviewer");
  await shot(page, "09-farid-escalation");
  const [ev] = dbRows<{ route: string; rubric_version: string; model_version: string; evidence: string }>("SELECT route, rubric_version, model_version, evidence FROM evaluations WHERE id = 'EV-88140'");
  expect(ev.route).toBe("human_reviewer");
  expect(ev.rubric_version).toContain("QA-Digital v3.2");
  expect(ev.model_version).toContain("airis-reference v2.1");
  expect(ev.evidence.length).toBeGreaterThan(20);
});

test("Human approval for high risk: Mei Ling's goodwill credit is blocked until approved, then the approver and time are in the audit", async () => {
  await mailRow(/Mei Ling/).filter({ hasText: /Live Chat/ }).click();
  await expect(detail().getByRole("heading", { name: /Mei Ling T\. · DEMO-103655/ })).toBeVisible();
  const rec = card("Recommendation");
  await expect(rec).toContainText("Goodwill credit of RM 30 on the next bill");
  await expect(rec).toContainText(/Blocked · Do not act on this recommendation until it is approved/);
  expect(auditRows("evaluation.recommendation_approved", "EV-88213"), "nothing approved yet").toHaveLength(0);
  expect(dbRows<{ approved_by: string | null }>("SELECT approved_by FROM evaluations WHERE id = 'EV-88213'")[0].approved_by).toBeNull();
  await shot(page, "10-mei-blocked");

  await page.getByRole("button", { name: "Approve Recommendation", exact: true }).click();
  await expect(rec.getByText(/Approved .* · Audit /)).toBeVisible({ timeout: T });
  await expect(rec).not.toContainText(/Blocked · Do not act/);
  await expect(page.getByRole("button", { name: "Approve Recommendation", exact: true })).toHaveCount(0);
  await expect(rec).toContainText(/Approved by Chiew/i);
  await shot(page, "11-mei-approved");

  const rows = auditRows("evaluation.recommendation_approved", "EV-88213");
  expect(rows).toHaveLength(1);
  expect(rows[0].actor).toBe("chiew");
  const p = JSON.parse(rows[0].payload ?? "{}") as { approver: string; approvedAt: string };
  expect(p.approver).toBe("chiew");
  expect(Date.parse(p.approvedAt)).toBeGreaterThan(Date.now() - 120_000);
  expect(Date.parse(rows[0].at)).toBeGreaterThan(Date.now() - 120_000);
  const [ev] = dbRows<{ approved_by: string; approved_at: string }>("SELECT approved_by, approved_at FROM evaluations WHERE id = 'EV-88213'");
  expect(ev.approved_by).toBe("chiew");
  expect(ev.approved_at).toBe(p.approvedAt);
  expect(await text(rec)).toMatch(/\bAudit\b/);
});

test("Wi-Fi off: the browser asked only this machine, with no page errors", () => {
  expect(app.external).toEqual([]);
  expect(app.pageErrors).toEqual([]);
});
