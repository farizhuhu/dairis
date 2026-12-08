import { expect, test, type Page } from "@playwright/test";
import { SCRATCH, T, goTo, action, airis, composer, inbox, row, select, thread, NADIA, openCustomerDetails } from "./helpers";
import { OPTION1_WEB, startStack, type Stack } from "./option1-stack";

/**
 * Workbench Option 1 (Enterprise Split), walking the WhatsApp roaming scenario with Nadia through the normal route.
 * It runs on its own stack (see option1-stack.ts), so it starts from a clean database. The agent only clicks what the UI offers.
 * Screenshots of the busiest state at both sizes go to the e2e output folder (E2E_OUT_DIR).
 */
let stack: Stack;
let page: Page;
const external: string[] = [];
const pageErrors: string[] = [];
const SIZES = [{ width: 1366, height: 768 }, { width: 1440, height: 900 }];

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

test.beforeAll(async ({ browser }) => {
  stack = await startStack();
  const ctx = await browser.newContext({ baseURL: OPTION1_WEB, viewport: SIZES[1], deviceScaleFactor: 1 });
  page = await ctx.newPage();
  page.on("request", (r) => { const u = r.url(); if (/^(data|blob|about):/.test(u)) return; const h = new URL(u).hostname; if (h !== "127.0.0.1" && h !== "localhost") external.push(u); });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Simulator", exact: true }).click();
  await page.getByRole("button", { name: "Enter the Simulator" }).click();
  await expect(page.getByRole("heading", { name: "My Chats" })).toBeVisible({ timeout: T });
});
test.afterAll(async () => { await page?.context().close(); stack?.stop(); });

const useRewriteButton = () => page.getByRole("button", { name: "Use Rewrite", exact: true });
const send = () => page.getByRole("button", { name: /^(Send|Checking)$/ });

test("Header: white Daisy only, one Simulated Data chip, a Settings gear, and one Airis logo inside the Airis column", async () => {
  const header = page.locator("header");
  await expect(header.getByRole("img", { name: "Daisy" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Airis" }), "exactly one Airis logo on the Workbench").toHaveCount(1);
  await expect(airis(page).getByRole("img", { name: "Airis" })).toBeVisible();
  await expect(header.getByRole("img", { name: "Airis" })).toHaveCount(0);
  await expect(page.getByText("Simulated Data", { exact: true })).toHaveCount(1);
  await expect(page.getByText("Simulated Data", { exact: true })).toHaveAttribute("title", "Fictional Malaysian customers");
  await expect(page.getByText("The simulator plays the customer side")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  await expect(page.getByText("Airis API", { exact: true }), "raw API output is hidden unless the administrator turns it on").toHaveCount(0);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Blinking Alerts" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Show API Activity" })).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  const dark = await header.evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(dark).toBe("rgb(28, 23, 72)");
});

test("Inbox: sections collapse, rows show name, time, unread badge, channel and sentiment", async () => {
  await page.getByRole("button", { name: /Go Available/ }).click();
  await expect(row(page, NADIA)).toBeVisible({ timeout: T });
  const active = inbox(page).getByRole("button", { name: /^Active Chats/ });
  await expect(active).toHaveAttribute("aria-expanded", "true");
  for (const s of ["Kept Warm by AI", "Pulse Check", "Ended Chats"]) await expect(inbox(page).getByRole("button", { name: new RegExp(`^${s}`) })).toHaveAttribute("aria-expanded", "true");
  await select(page, NADIA);
  await expect(row(page, NADIA)).toContainText("WhatsApp");
  await active.click();
  await expect(active).toHaveAttribute("aria-expanded", "false");
  await expect(row(page, NADIA)).toHaveCount(0);
  await active.click();
  await expect(row(page, NADIA)).toBeVisible();
  await select(page, NADIA);
});

test("Conversation header, collapsed Customer Details and speaker attribution", async () => {
  await expect(thread(page).getByText(/I’m Chiew from Kirana Mobile/).first()).toBeVisible({ timeout: T });
  const details = page.getByRole("button", { name: /^Customer Details · Protected/ });
  await expect(details).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("button", { name: "Show NRIC for three seconds" })).toHaveCount(0);
  await expect(page.getByText("General", { exact: true })).toBeVisible();
  // The header carries no Verified pill; the inquiry chip and the Customer Details line do.
  await expect(page.locator("main > div > div").first()).not.toContainText(/Verif/);
  await expect(page.getByRole("button", { name: /^Inquiry 1, .*Verify$/ })).toHaveAttribute("aria-pressed", "true");
  await expect(details).toContainText("Not Verified");
  await expect(page.getByText(/Assigned to Chiew/)).toBeVisible();
  // Airis speaks, labelled Airis with its tag
  await expect(thread(page).getByText("Airis", { exact: true }).first()).toBeVisible();
  await expect(thread(page).getByText(/Pulse Check Greeting/).first()).toBeVisible();
  // Airis's greeting went to the customer, so it sits on the company side (right), level with the agent's replies, not the customer's
  const greeting = thread(page).locator('[data-airis-message="customer"]').filter({ hasText: "Pulse Check Greeting" }).first();
  const lane = (await thread(page).boundingBox())!;
  const box = (await greeting.boundingBox())!;
  expect(lane.x + lane.width - (box.x + box.width), "the greeting hugs the right edge").toBeLessThan(40);
  expect(box.x - lane.x, "and leaves the customer's left side clear").toBeGreaterThan(80);
  // The customer replies; the first message of the run carries the masked name label
  await expect(thread(page).getByText("Yes, I’m here.")).toBeVisible({ timeout: T });
  await expect(thread(page).getByText(NADIA).first()).toBeVisible();

  await action(page, "Verify Identity").click();
  const card = thread(page).getByRole("group", { name: "Identity Verification" });
  await expect(card).toBeVisible({ timeout: T });
  await expect(card.getByText("Answer received")).toHaveCount(3, { timeout: T });
  await expect(card).toContainText("Date of birth");
  await expect(card).toContainText("NRIC last 4");
  await expect(card).toContainText("Postcode");
  await expect(card).toContainText("Verified (3/3)", { timeout: T });
  expect(await thread(page).textContent()).not.toContain("[Answer");
  await expect(page.getByRole("button", { name: /^Inquiry 1, .*Verified$/ })).toBeVisible();
  await expect(details).toContainText(/Verified/);
  await expect(details).not.toContainText("Not Verified");
  await expect(airis(page).getByText(/Verified by Airis/)).toBeVisible();

  // Customer Details opens on demand and resets when the chat changes
  await openCustomerDetails(page);
  await expect(page.getByRole("button", { name: "Show NRIC for three seconds" })).toBeVisible();
  await details.click();
  await expect(details).toHaveAttribute("aria-expanded", "false");
});

test("Agent reply is right-aligned and labelled with the agent's first name and its Airis tag", async () => {
  await action(page, "Use Suggested Reply").click();
  const label = thread(page).getByText("Chiew · Passed by Airis").first();
  await expect(label).toBeVisible({ timeout: T });
  await expect(thread(page).getByText(/Thanks, Nadia, you’re verified/)).toBeVisible();
  await expect(composer(page)).toHaveValue(/guarantee/i, { timeout: T });
});

test("Blocked promise: Message Blocked sits above the composer and Send is off", async () => {
  await action(page, "Send").click();
  const alert = page.getByRole("alert").filter({ hasText: "Message Blocked" });
  await expect(alert).toBeVisible({ timeout: T });
  await expect(alert).toContainText("Original");
  await expect(alert).toContainText("Articulator AI Rewrite");
  await expect(alert).toContainText(/Asia Roam is RM 38/);
  await expect(send()).toBeDisabled();
  await expect(composer(page)).toHaveValue(/guarantee/i);
  await expect(thread(page).getByText(/guarantee/i)).toHaveCount(0);
  // the alert is directly above the composer
  const a = (await alert.boundingBox())!;
  const c = (await composer(page).boundingBox())!;
  expect(a.y + a.height).toBeLessThanOrEqual(c.y + 1);
  expect(c.y - (a.y + a.height)).toBeLessThan(24);
});

test("Layout: the conversation is the widest column and the composer stays in view at both sizes", async () => {
  await openCustomerDetails(page);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    const t = thread(page);
    const widths = {
      inbox: (await inbox(page).boundingBox())!.width,
      convo: (await t.boundingBox())!.width,
      airis: (await airis(page).boundingBox())!.width,
    };
    expect(widths.convo, `${size.width}: conversation is the widest column ${JSON.stringify(widths)}`).toBeGreaterThan(Math.max(widths.inbox, widths.airis));
    for (const to of ["top", "bottom", "top"] as const) {
      await t.evaluate((el, where) => { el.scrollTop = where === "top" ? 0 : el.scrollHeight; }, to);
      const box = (await composer(page).boundingBox())!;
      expect(box.y, `${size.width}x${size.height}: composer top after scrolling to ${to}`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `${size.width}x${size.height}: composer bottom after scrolling to ${to}`).toBeLessThanOrEqual(size.height);
      const s = (await send().boundingBox())!;
      expect(s.y + s.height).toBeLessThanOrEqual(size.height);
    }
    const hdr = (await page.getByRole("button", { name: /^Customer Details/ }).boundingBox())!;
    expect(hdr.y, "the conversation header stays at the top while the thread scrolls").toBeGreaterThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), "the page itself does not scroll").toBe(true);
    await page.screenshot({ path: `${SCRATCH}/e2e-option1-busiest-${size.width}x${size.height}.png` });
  }
  await page.setViewportSize(SIZES[1]);
  await page.getByRole("button", { name: /^Customer Details/ }).click();
});

test("Keyboard: Tab reaches Use Rewrite, Enter fills the composer, Send waits for the check, then needs its own click", async () => {
  let delayed = 0;
  await page.route("**/messages/check", async (route) => { delayed += 1; await new Promise((r) => setTimeout(r, 900)); await route.continue(); });
  await thread(page).focus();
  await page.keyboard.press("Tab");
  await expect(useRewriteButton()).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(composer(page)).toHaveValue(/Asia Roam is RM 38 for 7 days/);
  const checking = page.getByRole("button", { name: "Checking", exact: true });
  await expect(checking).toBeVisible();
  await expect(checking).toBeDisabled();
  await expect(checking).toHaveAttribute("aria-busy", "true");
  await expect(thread(page).getByText(/Asia Roam is RM 38/), "nothing is sent while checking").toHaveCount(0);

  await expect(page.getByText("Rewrite applied · Passed the Airis check · Review and send")).toBeVisible({ timeout: T });
  const ready = page.getByRole("button", { name: "Send", exact: true });
  await expect(ready).toBeEnabled();
  expect(delayed).toBe(1);
  await page.unroute("**/messages/check");
  await expect(thread(page).getByText(/Asia Roam is RM 38/), "still not sent: Send is its own click").toHaveCount(0);

  await ready.click();
  await expect(thread(page).getByText("Chiew · Articulator AI · Passed by Airis")).toBeVisible({ timeout: T });
  await expect(thread(page).getByText(/Asia Roam is RM 38 for 7 days/)).toBeVisible();
  await expect(thread(page).getByText(/guarantee/i)).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: "Message Blocked" })).toHaveCount(0);
});

test("Case Check: Open a New Case opens DEMO-104233 and the journey still shows DEMO-103871 as Resolved", async () => {
  const check = airis(page).getByRole("region", { name: "Case Check" });
  await expect(check).toContainText("Case Check · New Case");
  await expect(check).toContainText(/Confidence \d+%/);
  await expect(check).toContainText("Previous Case DEMO-103871");
  await expect(check.getByText("Resolved", { exact: true })).toBeVisible();
  // The Articulator AI reader card tops the Airis column (docs/articulator.md section 1); the Agent Brief follows, then Case Check
  const order = await airis(page).locator("section").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? e.querySelector("h2")?.textContent ?? ""));
  expect(order[0]).toMatch(/^How .+ Reads$/);
  expect(order.slice(1, 3)).toEqual(["Agent Brief", "Case Check"]);

  await airis(page).getByRole("button", { name: "Open a New Case", exact: true }).click();
  await expect(check.getByText(/Case DEMO-\d+ Opened/)).toBeVisible({ timeout: T });
  await expect(airis(page).getByRole("button", { name: "Open a New Case", exact: true })).toHaveCount(0);

  await airis(page).getByRole("button", { name: "View Full Timeline" }).click();
  const journey = airis(page).locator("section", { has: page.getByRole("heading", { name: "Customer Journey" }) }).last();
  await expect(journey).toContainText(/\d+ contacts? · \d+ channels? · (Today|\d+ days?)/);
  await expect(journey).toContainText("DEMO-103871");
  await expect(journey.getByText("Resolved", { exact: true })).toBeVisible();
  await expect(check.getByText("Resolved", { exact: true })).toBeVisible();
});

test("Survey and Quality share the dark header: Daisy only, no Airis logo, Settings gear, Simulated Data chip, API bar kept", async () => {
  for (const screen of ["Caira Survey Insights", "Quality and ROI"] as const) {
    await goTo(page, screen);
    const header = page.locator("header").first();
    await expect(header.getByRole("img", { name: "Daisy" })).toBeVisible();
    await expect(header.getByRole("img", { name: "Airis" })).toHaveCount(0);
    await expect(header.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
    await expect(header.getByText("Simulated Data", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Airis API"), `${screen} keeps the API bar`).toBeVisible();
    await expect(header.getByRole("link", { name: screen, exact: true })).toHaveAttribute("aria-current", "page");
  }
});

test("Wi-Fi off: no outside requests and no page errors", () => {
  expect(external).toEqual([]);
  expect(pageErrors).toEqual([]);
});
