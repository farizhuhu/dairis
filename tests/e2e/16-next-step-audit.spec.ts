import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { MEI, SCRATCH, T, action, composer, select, thread } from "./helpers";
import { NEXTSTEP_WEB, PORTS, startStack, type Stack } from "./nextstep-stack";

/**
 * No Next Step and the chat Audit Trail (docs/next-step-audit-trail.md section 4). Mei Ling's chat at step 2: the presenter's incomplete reply
 * is stopped, the verified details are found and added, the reply goes, and the Audit Trail shows what the API recorded. Runs on its own stack
 * (nextstep-stack.ts) with NEXT_STEP_CHECK on, SEND_PAUSE=off, reminders and reply consolidation off. The agent only clicks what the UI offers;
 * the browser may ask only this machine. Screenshots (1366 x 768, deviceScaleFactor 2) go to <E2E_OUT_DIR>/next-step.
 */
let stack: Stack;
let page: Page;
const external: string[] = [];
const pageErrors: string[] = [];
const SHOTS = `${SCRATCH}/next-step`;
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, animations: "disabled" });
const API = `http://127.0.0.1:${PORTS.api}`;

const DEMO = "The line check shows the signal dipping every evening, so a restart won’t fix it.";
const INSERT = "I’ve booked a technician for tomorrow, 10 am to 12 pm.";
const sendButton = () => page.getByRole("button", { name: "Send", exact: true });
const panel = () => page.getByRole("group", { name: "No Next Step" });

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  stack = await startStack();
  const ctx = await browser.newContext({ baseURL: NEXTSTEP_WEB, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2 });
  page = await ctx.newPage();
  page.on("request", (r) => { const u = r.url(); if (/^(data|blob|about):/.test(u)) return; const h = new URL(u).hostname; if (h !== "127.0.0.1" && h !== "localhost") external.push(u); });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Simulator", exact: true }).click();
  await page.getByRole("button", { name: "Enter the Simulator" }).click();
  await expect(page.getByRole("heading", { name: "My Chats" })).toBeVisible({ timeout: T });
  await page.getByRole("button", { name: /Go Available/ }).click();
  await expect(page.locator("[data-chat-id]").nth(2)).toBeVisible({ timeout: 90_000 });
});
test.afterAll(async () => { await page?.context().close(); stack?.stop(); });

test("The setting is on for this stack", async () => {
  expect((await (await fetch(`${API}/v1/settings`)).json()).nextStepCheck).toBe(true);
});

test("Mei Ling at step 2: the incomplete reply is stopped by No Next Step and nothing is sent", async () => {
  await select(page, MEI);
  await expect(thread(page).getByText("Yes, still here.")).toBeVisible({ timeout: T });
  await action(page, "Use Suggested Reply").click();
  await expect(thread(page).getByText("OK. It happens around 8 pm every night.")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "More Chat Actions" }).click();
  await page.getByRole("menuitem", { name: "Agent Types an Incomplete Reply (Demo)" }).click();
  await expect(composer(page)).toHaveValue(DEMO);
  await sendButton().click();
  await expect(panel()).toBeVisible({ timeout: T });
  await expect(panel()).toContainText("Mei Ling won’t know what happens next. Say what will happen and when, using verified details only.");
  await expect(panel()).toContainText("Next Step Rule v1 · Rules only, no AI cost");
  await expect(panel().getByRole("button", { name: "Find Verified Details" })).toBeVisible();
  await expect(panel().getByRole("button", { name: "Send Anyway" })).toBeVisible();
  await expect(thread(page).getByText(DEMO)).toHaveCount(0);
  await expect(composer(page)).toHaveValue(DEMO);
  // Amber, pastel, never brand red.
  const css = await panel().evaluate((e) => { const s = getComputedStyle(e); return { bg: s.backgroundColor, border: s.borderTopColor }; });
  expect(css.bg).toBe("rgb(255, 241, 204)");
  expect(`${css.bg} ${css.border}`).not.toContain("rgb(200, 16, 46)");
  await shot("01-no-next-step");
});

test("Find Verified Details shows the case record card", async () => {
  await panel().getByRole("button", { name: "Find Verified Details" }).click();
  const card = page.getByRole("region", { name: "Verified in the Case Record" });
  await expect(card).toBeVisible({ timeout: T });
  await expect(card).toContainText("Technician Visit");
  await expect(card).toContainText("Booked for tomorrow, 10 am to 12 pm");
  await expect(card).toContainText("Case DEMO-103655");
  await expect(card.getByRole("button", { name: "Add to Reply" })).toBeVisible();
  await shot("02-verified-details");
});

test("Add to Reply completes the draft, the panel goes and Send puts the message in the thread", async () => {
  await page.getByRole("button", { name: "Add to Reply" }).click();
  await expect(composer(page)).toHaveValue(`${DEMO} ${INSERT}`);
  await expect(composer(page)).toBeFocused();
  await expect(panel()).toHaveCount(0, { timeout: T });
  await expect(page.getByText("Next Step Included", { exact: true })).toBeVisible({ timeout: T });
  await sendButton().click();
  await expect(thread(page).getByText(`${DEMO} ${INSERT}`)).toBeVisible({ timeout: T });
  await expect(panel()).toHaveCount(0);
  await shot("03-sent");
});

test("The Audit Trail shows Reply Sent, Verified Details Retrieved and No Next Step, newest first, with the rule in Checked By", async () => {
  await page.getByRole("button", { name: "Audit Trail" }).click();
  const dialog = page.getByRole("dialog", { name: "Audit Trail" });
  await expect(dialog).toBeVisible({ timeout: T });
  await expect(dialog.getByText("Every Airis decision on this chat, newest first.")).toBeVisible();
  for (const h of ["Time", "Decision", "Checked By", "Actor", "Outcome"]) await expect(dialog.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  const rows = dialog.locator("tbody tr");
  await expect(rows.nth(0)).toContainText("Reply Sent", { timeout: T });
  await expect(rows.nth(0)).toContainText("Message Check · ");
  await expect(rows.nth(0)).toContainText("(mock)");
  await expect(rows.nth(1)).toContainText("Verified Details Retrieved");
  await expect(rows.nth(1)).toContainText("Next Step Rule v1");
  await expect(rows.nth(1)).toContainText("From Case DEMO-103655");
  await expect(rows.nth(2)).toContainText("No Next Step");
  await expect(rows.nth(2)).toContainText("Next Step Rule v1");
  await expect(rows.nth(2)).toContainText("Chiew (Agent)");
  await expect(rows.nth(2)).toContainText("Not sent. Airis asked for the next step");
  const flagBg = await rows.nth(2).getByText("No Next Step", { exact: true }).evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(flagBg).toBe("rgb(255, 241, 204)");
  await shot("04-audit-trail");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("Nothing left this machine and the page threw no errors", async () => {
  expect(external).toEqual([]);
  expect(pageErrors).toEqual([]);
});
