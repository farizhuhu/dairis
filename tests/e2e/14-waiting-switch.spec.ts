import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { MEI, SCRATCH, T, action, inbox, select, thread } from "./helpers";
import { WAITING_WEB, startStack, type Stack } from "./waiting-stack";

/**
 * Waiting for Agent / Waiting for Customer switch (docs/waiting-switch.md section 4). Mei Ling's chat, the composer toggle and
 * her inbox row. Runs on its own stack (waiting-stack.ts) with reminders and reply consolidation off. The agent only clicks what
 * the UI offers; the browser may ask only this machine. Screenshots (1366 x 768, deviceScaleFactor 2) go to <E2E_OUT_DIR>/waiting-switch.
 */
let stack: Stack;
let page: Page;
const external: string[] = [];
const pageErrors: string[] = [];
const SHOTS = `${SCRATCH}/waiting-switch`;
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, animations: "disabled" });

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

const toggle = (side?: "Agent" | "Customer") => page.getByRole("button", { name: side ? `Waiting for ${side}` : /^Waiting for (Agent|Customer)$/, exact: !!side });
const sendBtn = () => page.getByRole("button", { name: "Send", exact: true });
/** The one toggle button sits in the composer row, in the same row as Send and wholly to its left, with no overlap and the same height. */
async function expectLeftOfSend() {
  const t = (await toggle().boundingBox())!;
  const s = (await sendBtn().boundingBox())!;
  expect(Math.abs(t.y + t.height / 2 - (s.y + s.height / 2)), "same row as Send").toBeLessThan(2);
  expect(Math.abs(t.height - s.height), "same height as Send").toBeLessThan(1);
  expect(t.x + t.width, "toggle wholly left of Send").toBeLessThanOrEqual(s.x);
}
const caption = () => page.locator("[data-waiting-caption]");
const meiRow = () => inbox(page).locator("[data-chat-id]").filter({ hasText: MEI });
const turnOf = () => meiRow().locator("[data-turn]");
/** The inbox rows from top to bottom, with the turn arrow each shows. */
const order = () => inbox(page).locator("[data-chat-id]").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-chat-id")!, turn: e.querySelector("[data-turn]")?.getAttribute("data-turn") ?? null })));

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  stack = await startStack();
  const ctx = await browser.newContext({ baseURL: WAITING_WEB, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2 });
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

test("A chat waiting on the agent: the switch shows Agent, the row has the down arrow and the timer", async () => {
  await select(page, MEI);
  await expect(thread(page).getByText("Yes, still here.")).toBeVisible({ timeout: T });
  await expect(turnOf()).toHaveAttribute("data-turn", "agent", { timeout: T });
  await expect(meiRow().locator("[data-wait-timer]")).toHaveCount(1);
  await expect(page.getByRole("radiogroup", { name: "Waiting for" }), "no switch in the chat header any more").toHaveCount(0);
  await expect(toggle()).toHaveCount(1);
  await expect(toggle("Agent")).toBeVisible();
  await expect(toggle("Agent")).toHaveAttribute("title", "Switch to Waiting for Customer");
  await expect(toggle("Agent")).toHaveText("Waiting for Agent");
  expect(await toggle().evaluate((el) => getComputedStyle(el).backgroundColor), "agent state is filled purple").toBe("rgb(93, 63, 211)");
  expect(await toggle().evaluate((el) => getComputedStyle(el).color)).toBe("rgb(255, 255, 255)");
  await expectLeftOfSend();
  await expect(caption()).toHaveCount(0);
  await expect(turnOf()).toHaveAttribute("aria-label", "Waiting on you");
  // At least one other chat still waits on the agent, so the move below is meaningful.
  await expect.poll(async () => (await order()).filter((r) => r.turn === "agent").length, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  await shot("01-agent-auto");
});

test("Customer: the caption shows, the arrow points up, the timer goes and the row moves below every chat waiting on the agent", async () => {
  await toggle("Agent").click();
  await expect(toggle("Customer")).toBeVisible({ timeout: T });
  await expect(toggle("Customer")).toHaveAttribute("title", "Switch to Waiting for Agent");
  expect(await toggle().evaluate((el) => getComputedStyle(el).backgroundColor), "customer state is pale grey").toBe("rgb(227, 227, 232)");
  await expectLeftOfSend();
  await expect(caption()).toHaveText(/^Set by you at \d{1,2}:\d{2} (am|pm) · Until the next message$/);
  await expect(turnOf()).toHaveAttribute("data-turn", "customer", { timeout: T });
  await expect(turnOf()).toHaveAttribute("aria-label", "Waiting on customer · Set by agent");
  await expect(meiRow().locator("[data-wait-timer]")).toHaveCount(0);
  await shot("02-set-customer");
  const below = async () => {
    const rows = await order();
    const id = await meiRow().getAttribute("data-chat-id");
    return rows.findIndex((r) => r.id === id) > rows.map((r) => r.turn).lastIndexOf("agent");
  };
  await expect.poll(below, { message: "Mei Ling's row is below every row still waiting on the agent", timeout: T }).toBe(true);
  await shot("03-inbox-moved");
});

test("Agent: back to automatic, no caption", async () => {
  await toggle("Customer").click();
  await expect(toggle("Agent")).toBeVisible({ timeout: T });
  await expect(caption()).toHaveCount(0);
  await expect(turnOf()).toHaveAttribute("data-turn", "agent", { timeout: T });
  await expect(turnOf()).toHaveAttribute("aria-label", "Waiting on you");
  await expect(meiRow().locator("[data-wait-timer]")).toHaveCount(1);
});

test("A reply makes it Waiting on Customer by the normal rule; Agent then sets it by hand and the timer starts from 0:0x", async () => {
  await page.getByRole("button", { name: "More Chat Actions" }).click();
  await page.getByRole("menuitem", { name: "Customer Goes Quiet (Demo)" }).click();
  await action(page, "Use Suggested Reply").click();
  await expect(turnOf()).toHaveAttribute("data-turn", "customer", { timeout: 60_000 });
  await expect(toggle("Customer")).toBeVisible({ timeout: T });
  await expect(caption()).toHaveCount(0);
  await expect(turnOf()).toHaveAttribute("aria-label", "Waiting on customer");

  await toggle("Customer").click();
  await expect(toggle("Agent")).toBeVisible({ timeout: T });
  await expect(caption()).toHaveText(/^Set by you at \d{1,2}:\d{2} (am|pm) · Until the next message$/);
  await expect(turnOf()).toHaveAttribute("data-turn", "agent", { timeout: T });
  await expect(turnOf()).toHaveAttribute("aria-label", "Waiting on you · Set by agent");
  await expect(meiRow().locator("[data-wait-timer]")).toHaveText(/^0:0\d$/);
  await shot("04-set-agent-after-reply");
});

test("One button toggles both ways, by keyboard too, and still sits left of Send at 1366 and 1536 wide", async () => {
  await toggle("Agent").focus();
  await page.keyboard.press("Enter");
  await expect(toggle("Customer")).toBeVisible({ timeout: T });
  await expect(toggle("Customer")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(toggle("Agent")).toBeVisible({ timeout: T });
  for (const width of [1366, 1536]) {
    await page.setViewportSize({ width, height: 768 });
    await expectLeftOfSend();
    await expect(toggle()).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 1366, height: 768 });
});

test("Nothing left this machine and the page threw no errors", async () => {
  expect(external).toEqual([]);
  expect(pageErrors).toEqual([]);
});
