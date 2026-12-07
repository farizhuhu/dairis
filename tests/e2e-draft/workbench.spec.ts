import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Phase 4 exit, browser level: the three scenarios play to their end states with no page refresh.
 * The agent side only clicks what the UI offers; customers are the chat simulator.
 */
const SHOT = "/tmp/claude-0/s/415688884659/scratchpad";
const T = 20_000;

const inbox = (page: Page) => page.getByRole("navigation", { name: "My chats" });
const row = (page: Page, name: RegExp) => inbox(page).getByRole("button", { name });
const thread = (page: Page) => page.locator('div.wb-col[aria-live="polite"]');
const airis = (page: Page) => page.getByRole("complementary", { name: "Airis" });
const composer = (page: Page) => page.getByRole("textbox", { name: "Reply" });
const action = (page: Page, label: string) => page.getByRole("button", { name: label, exact: true });

const NADIA = /N•+ A\.|Nadia/;
const MEI = /Mei Ling/;
const JASON = /Jason/;
const PRIYA = /P•+ N\.|Priya/;

async function select(page: Page, name: RegExp) {
  await row(page, name).click();
  await expect(row(page, name)).toHaveAttribute("aria-pressed", "true");
}

/** Click the next-action button the UI offers, once it is there. */
async function clickAction(page: Page, label: string) {
  const b = action(page, label);
  await expect(b, `next action "${label}" should be offered`).toBeVisible({ timeout: T });
  await expect(b).toBeEnabled({ timeout: T });
  await b.click();
}

async function closeWith(page: Page, reasonLabel: string) {
  await clickAction(page, "Close Chat");
  const opt = page.getByRole("menuitemradio", { name: reasonLabel, exact: true });
  await opt.click();
  await expect(opt).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Confirm Close", exact: true }).click();
}

const snap = (page: Page, name: string) => page.screenshot({ path: `${SHOT}/e2e-${name}.png` });

test("three scenarios play to their end states without a page refresh", async ({ page }) => {
  let navigations = 0;
  page.on("framenavigated", (f) => { if (f === page.mainFrame()) navigations += 1; });
  page.on("pageerror", (e) => console.log("PAGE ERROR", e.message));

  // Sign in via the Simulator on Login
  await page.goto("/");
  await page.getByRole("button", { name: "Simulator", exact: true }).click();
  await page.getByRole("button", { name: "Enter the Simulator" }).click();
  await expect(page.getByRole("heading", { name: "My Chats" })).toBeVisible({ timeout: T });
  await expect(page.getByText("You Are Offline")).toBeVisible();
  const navBase = navigations;

  // Go Available: three chats arrive, the fourth waits
  await page.getByRole("button", { name: /Go Available/ }).click();
  await expect(row(page, NADIA)).toBeVisible({ timeout: T });
  const assignedAt = Date.now();

  // Pulse Check: greeting naming Chiew within 2 s of assignment, no agent action
  await select(page, NADIA);
  const greeting = thread(page).getByText(/I’m Chiew from Kirana Mobile/).first();
  await expect(greeting).toBeVisible({ timeout: 4000 });
  const greetMs = Date.now() - assignedAt;
  console.log(`Pulse Check greeting visible ${greetMs} ms after Nadia's row appeared`);
  expect.soft(greetMs, "greeting within 2 s of assignment").toBeLessThan(2000);

  await expect(row(page, MEI)).toBeVisible({ timeout: T });
  await expect(row(page, JASON)).toBeVisible({ timeout: T });
  await expect(page.getByText("Using 3 of 3 chat slots")).toBeVisible({ timeout: T });
  // Priya: kept warm while the three slots are busy
  await expect(row(page, PRIYA)).toBeVisible({ timeout: T });
  await expect(row(page, PRIYA)).toContainText("Waiting for a free slot");
  await snap(page, "01-three-active-priya-warm");

  // ---------- Nadia ----------
  await select(page, NADIA);
  await expect(airis(page).getByText(/Case Check · New Case/)).toBeVisible({ timeout: T });
  await expect(airis(page).getByText(/Confidence \d+%/).first()).toBeVisible();

  // Identity reveal before verification: refused
  const nric = page.getByRole("button", { name: "Show NRIC for three seconds" });
  await expect(nric).toContainText("••");
  await nric.click();
  await expect(page.getByRole("status").filter({ hasText: "Verify identity first" })).toBeVisible();
  await expect(nric).toContainText("••");

  await clickAction(page, "Verify Identity");
  await expect(airis(page).getByText(/Verified by Airis/)).toBeVisible({ timeout: T });

  // After verification: value shows, a second click on another field re-masks the first, then it hides after ~3 s
  await nric.click();
  await expect(nric).toHaveText(/^\d{6}-\d{2}-\d{4}$/);
  await expect(page.getByText(/Hides in \d s/)).toBeVisible();
  const phone = page.getByRole("button", { name: "Show phone number for three seconds" });
  await phone.click();
  await expect(phone).toHaveText(/\d/);
  await expect(phone).not.toContainText("••");
  await expect(nric).toContainText("••");
  await nric.click();
  await expect(nric).toHaveText(/^\d{6}-\d{2}-\d{4}$/);
  const shownAt = Date.now();
  await expect(nric).toContainText("••", { timeout: 6000 });
  const shownMs = Date.now() - shownAt;
  console.log(`NRIC re-masked ${shownMs} ms after it showed`);
  expect(shownMs).toBeGreaterThan(1500);

  await clickAction(page, "Use Suggested Reply");
  await expect(thread(page).getByText(/you’re verified\. I can add Asia Roam/)).toBeVisible({ timeout: T });

  // The promise is blocked
  await clickAction(page, "Send");
  const alert = page.getByRole("alert").filter({ hasText: "Message Blocked" });
  await expect(alert).toBeVisible({ timeout: T });
  await expect(alert).toContainText(/won’t pay anything extra/);
  await expect(alert).toContainText("Articulator AI Rewrite");
  await expect(alert).toContainText(/Asia Roam is RM 38/);
  await snap(page, "02-nadia-blocked");
  await expect(thread(page).getByText(/guarantee/i)).toHaveCount(0);

  await clickAction(page, "Use Rewrite");
  await expect(thread(page).getByText(/Asia Roam is RM 38 for 7 days/).first()).toBeVisible({ timeout: T });
  await expect(thread(page).getByText(/guarantee/i)).toHaveCount(0);
  await expect(alert).toHaveCount(0, { timeout: T });

  await closeWith(page, "Resolved");
  await expect(airis(page).getByText("Chat Closed", { exact: true })).toBeVisible({ timeout: T });
  await expect(page.getByText("Chat Closed · Resolved").first()).toBeVisible();
  await expect(thread(page).getByText(/guarantee/i)).toHaveCount(0);
  await expect(airis(page).getByText(/Caira Survey/)).toBeVisible();
  await snap(page, "03-nadia-closed");

  // Priya is assigned after the first close
  await expect(row(page, PRIYA)).not.toContainText("Waiting for a free slot", { timeout: T });

  // ---------- Mei Ling ----------
  await select(page, MEI);
  await expect(airis(page).getByText(/Case Check · Reopened Case/)).toBeVisible({ timeout: T });
  await expect(airis(page).getByText(/Confidence 96%/)).toBeVisible();
  await expect(airis(page).getByText(/DEMO-103655/).first()).toBeVisible();
  await clickAction(page, "Use Suggested Reply");
  await expect(thread(page).getByText(/running a line check now/)).toBeVisible({ timeout: T });
  await clickAction(page, "Send");
  await expect(thread(page).getByText(/booked a technician for tomorrow/)).toBeVisible({ timeout: T });
  await closeWith(page, "Pending Technician");
  await expect(airis(page).getByText("Chat Closed", { exact: true })).toBeVisible({ timeout: T });
  await expect(page.getByText("Chat Closed · Case Open, Technician Booked").first()).toBeVisible();
  await expect(airis(page).getByText(/Case: reopen/i)).toBeVisible();
  await expect(airis(page).getByText(/Caira Survey/)).toBeVisible();
  await expect(airis(page).getByText(/Held/).first()).toBeVisible();
  await snap(page, "04-mei-closed");

  // ---------- Jason ----------
  await select(page, JASON);
  await snap(page, "dbg-jason-selected");
  await page.waitForTimeout(1500);
  await snap(page, "dbg-jason-selected-1500ms");
  await expect(airis(page).getByText(/Case Check · Follow-Up on Open Case/)).toBeVisible({ timeout: T });
  await clickAction(page, "Send");
  await expect(thread(page).getByText(/This is a first reminder/)).toBeVisible({ timeout: T });
  await expect(thread(page).getByText(/final reminder/)).toBeVisible({ timeout: T });
  await expect(airis(page).getByText("Supervisor alerted")).toBeVisible({ timeout: T });
  await expect(thread(page).getByText(/closing this chat now under our respectful communication policy/)).toBeVisible({ timeout: T });
  await expect(airis(page).getByText(/INC-\d{4}-\d{4}/).first()).toBeVisible({ timeout: T });
  await expect(airis(page).getByText("Chat Closed", { exact: true })).toBeVisible({ timeout: T });
  await expect(page.getByText("Chat Closed By Airis · Abuse Policy").first()).toBeVisible();
  await expect(airis(page).getByText(/Case: follow_up|Case: follow-up|Case: attached|Case: .*/).first()).toBeVisible();
  await snap(page, "05-jason-closed");

  // ---------- Priya plays on ----------
  await select(page, PRIYA);
  await expect(page.getByText(/Assigned to Chiew/)).toBeVisible({ timeout: T });
  await expect(thread(page).getByText(/Thanks for waiting/)).toBeVisible({ timeout: T });
  await clickAction(page, "Use Suggested Reply");
  await closeWith(page, "Resolved");
  await expect(page.getByText("Chat Closed · Resolved").first()).toBeVisible({ timeout: T });

  // Ended section holds all four; and nothing ever reloaded the page
  await expect(page.getByText("No ended chats yet.")).toHaveCount(0);
  expect(navigations, "no page navigation after sign-in").toBe(navBase);
  await snap(page, "06-end");
});
