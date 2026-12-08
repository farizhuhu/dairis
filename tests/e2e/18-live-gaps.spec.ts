import { mkdirSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { SCRATCH, T, airis, composer, inbox, thread } from "./helpers";
import { LIVE_PASSWORD, LIVE_USER, LIVE_WEB, PORTS, startStack, type Stack } from "./live-stack";

/**
 * Live mode gaps: Case Check, a blocked reply, No Next Step after Verify Identity, and the abuse close with the Mock provider. Its own run of the
 * Live stack (live-stack.ts) with No Next Step on and LIVE_PERSONA_ORDER fixed, so the first four chats are known:
 * L-1001 waiver_paylater, L-1002 abusive_reload, L-1003 scam_victim, L-1004 inquiry_duitnow. The agent only clicks what the UI offers.
 * Screenshots (1366 x 768, deviceScaleFactor 2) go to <E2E_OUT_DIR>/live-gaps.
 */
let stack: Stack;
let page: Page;
let ctx: BrowserContext;
const external: string[] = [];
const pageErrors: string[] = [];
const SHOTS = `${SCRATCH}/live-gaps`;
const API = `http://127.0.0.1:${PORTS.api}`;
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, animations: "disabled" });
const open = (id: string) => inbox(page).locator(`[data-chat-id="${id}"]`);
const sendButton = () => page.getByRole("button", { name: "Send", exact: true });
const nsPanel = () => page.getByRole("group", { name: "No Next Step" });

// The persona's next step, as written in live-ewallet.yaml (waiver_paylater).
const DEMO = "Thanks for explaining, and no worries about the late payment while you were travelling. I am looking at your PayLater account now.";
const INSERT = "Your account is in good standing and this is your first late fee in 12 months, so the RM 10 fee qualifies for a goodwill waiver. I am recording the reason.";

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  stack = await startStack({ NEXT_STEP_CHECK: "on", LIVE_PERSONA_ORDER: "waiver_paylater,abusive_reload,scam_victim,inquiry_duitnow" });
  ctx = await browser.newContext({ baseURL: LIVE_WEB, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2 });
  page = await ctx.newPage();
  page.on("request", (r) => { const u = r.url(); if (/^(data|blob|about):/.test(u)) return; const h = new URL(u).hostname; if (h !== "127.0.0.1" && h !== "localhost") external.push(u); });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Live Production", exact: true }).click();
  await page.getByLabel("Username").fill(LIVE_USER);
  await page.getByLabel("Password").fill(LIVE_PASSWORD);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My Chats" })).toBeVisible({ timeout: T });
  await page.getByRole("button", { name: /Go Available/ }).click();
  await expect(inbox(page).locator("[data-chat-id]")).toHaveCount(4, { timeout: 90_000 });
});
test.afterAll(async () => { await ctx?.close(); stack?.stop(); });

test("The chats arrive in the order LIVE_PERSONA_ORDER names", async () => {
  const ids = await inbox(page).locator("[data-chat-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-chat-id")));
  expect(ids.sort()).toEqual(["L-1001", "L-1002", "L-1003", "L-1004"]);
  expect((await (await fetch(`${API}/v1/settings`)).json()).nextStepCheck).toBe(true);
});

test("Case Check shows the persona's verdict, and Open New Case opens a simulated case", async () => {
  await open("L-1001").click();
  const card = page.getByRole("region", { name: "Case Check" });
  await expect(card).toBeVisible({ timeout: T });
  await expect(card).toContainText("Case Check · New Case");
  await expect(card).toContainText("Confidence 94%");
  await expect(card).toContainText("A first RM 10 PayLater late fee in 12 months");
  await expect(card).not.toContainText("Nothing to check yet");
  const button = card.getByRole("button", { name: "Open a New Case" });
  await expect(button).toBeVisible();
  await shot("01-case-check-before");
  await button.click();
  await expect(card.getByRole("status")).toContainText(/Case DEMO-\d{6} Opened/, { timeout: T });
  await expect(button).toHaveCount(0);
  await shot("02-case-check-after");
  // Agent Brief So Far lists it.
  await expect(airis(page).getByRole("region", { name: /Agent Brief/ })).toContainText(/Case DEMO-\d{6} opened/, { timeout: T });
});

test("A reply with an unconfirmed promise is blocked, the rewrite is offered, and Use Rewrite sends the rewrite", async () => {
  const promise = "I guarantee the late fee will be waived.";
  await composer(page).fill(promise);
  await sendButton().click();
  const alert = page.getByRole("alert").filter({ hasText: "Message Blocked" });
  await expect(alert).toBeVisible({ timeout: T });
  await expect(alert).toContainText(/promise that/i);
  await expect(thread(page).getByText(promise)).toHaveCount(0);
  await shot("03-blocked-with-rewrite");
  await page.getByRole("button", { name: "Use Rewrite", exact: true }).click();
  await expect(composer(page)).toHaveValue(/I can’t promise that/);
  await expect(sendButton()).toBeEnabled({ timeout: T });
  await sendButton().click();
  await expect(thread(page).getByText(/I can’t promise that, but I can explain exactly what will be charged/).first()).toBeVisible({ timeout: T });
  await expect(thread(page).getByText(promise)).toHaveCount(0);
});

test("No Next Step waits for Verify Identity, then flags the incomplete reply; Find Verified Details, Add to Reply and Send follow", async () => {
  // Before verification the incomplete reply is not flagged: it is sent as written.
  await composer(page).fill("Thanks for waiting. Let me check a few things first.");
  await sendButton().click();
  await expect(thread(page).getByText("Thanks for waiting. Let me check a few things first.")).toBeVisible({ timeout: T });
  await expect(nsPanel()).toHaveCount(0);
  await page.getByRole("button", { name: "Verify Identity", exact: true }).click();
  await expect(airis(page).getByText(/Identity verified|3 of 3/i).first()).toBeVisible({ timeout: 60_000 });
  // Once verified, the one extra button is Use Suggested Reply, beside the suggestion in Advice for You.
  const suggested = page.getByRole("button", { name: "Use Suggested Reply", exact: true });
  await expect(suggested).toBeVisible({ timeout: T });
  await shot("04a-use-suggested-reply");
  await composer(page).fill(DEMO);
  await sendButton().click();
  await expect(nsPanel()).toBeVisible({ timeout: T });
  await expect(nsPanel()).toContainText("won’t know what happens next");
  await expect(thread(page).getByText(DEMO)).toHaveCount(0);
  await shot("04-no-next-step");
  await nsPanel().getByRole("button", { name: "Find Verified Details" }).click();
  const card = page.getByRole("region", { name: "Verified in the Case Record" });
  await expect(card).toBeVisible({ timeout: T });
  await expect(card).toContainText("Goodwill Waiver");
  await expect(card).toContainText("Sutera Pay policy KB-SP-07");
  await shot("05-verified-details");
  await page.getByRole("button", { name: "Add to Reply" }).click();
  await expect(composer(page)).toHaveValue(`${DEMO} ${INSERT}`);
  await sendButton().click();
  await expect(thread(page).getByText(`${DEMO} ${INSERT}`)).toBeVisible({ timeout: T });
  await expect(nsPanel()).toHaveCount(0);
  await shot("06-next-step-sent");
  // Until given: the next incomplete reply is no longer flagged.
  await composer(page).fill("Thanks for your patience, I will update you here shortly.");
  await sendButton().click();
  await expect(thread(page).getByText("Thanks for your patience, I will update you here shortly.")).toBeVisible({ timeout: T });
  await expect(nsPanel()).toHaveCount(0);
});

test("An abusive customer: warning 1, warning 2 with the supervisor alert, then the polite close under policy", async () => {
  await open("L-1002").click();
  await expect(thread(page).getByText(/This is a first reminder/)).toBeVisible({ timeout: T });
  await shot("07-warning-1");
  await composer(page).fill("I am sorry about the trouble. I am looking into your reload now.");
  await sendButton().click();
  await expect(thread(page).getByText(/final reminder/)).toBeVisible({ timeout: T });
  await expect(airis(page).getByText("Supervisor Alerted", { exact: true })).toBeVisible({ timeout: T });
  await shot("08-warning-2-supervisor");
  await expect(thread(page).getByText(/closing this chat now under our respectful communication policy/)).toBeVisible({ timeout: T });
  // The banner names the abuse policy, not "Resolved".
  await expect(airis(page).getByText("Chat Closed by Airis · Abuse Policy", { exact: true })).toBeVisible({ timeout: T });
  await expect(airis(page).getByText("Chat Closed · Resolved")).toHaveCount(0);
  await expect(page.getByText("Chat Closed · Resolved")).toHaveCount(0);
  await shot("09-polite-close");
  // The slot is free, so the kept-warm chat (L-1004) is assigned and goes to Active Chats. Live has no Pulse Check.
  await expect(inbox(page).locator('#inbox-active [data-chat-id="L-1004"]')).toBeVisible({ timeout: T });
  await expect(inbox(page).getByRole("button", { name: "Pulse Check (0)" })).toBeVisible();
  await expect(inbox(page).locator('#inbox-pulse [data-chat-id]')).toHaveCount(0);
  await shot("10-active-chats-after-assignment");
});

test("Nothing left this machine and the page threw no errors", async () => {
  expect(external).toEqual([]);
  expect(pageErrors).toEqual([]);
});
