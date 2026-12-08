import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { MEI, NADIA, SCRATCH, T, airis, select, thread } from "./helpers";
import { MOODS_WEB, startStack, type Stack } from "./moods-stack";

/**
 * Multiple inquiries and Find an Account (docs/multi-inquiry.md section 7): Mei Ling's same-owner flow from the presenter
 * control to a revealed field on inquiry 2, Nadia's different-owner flow through authorisation, and typed searches.
 * Runs on its own stack (moods-stack.ts). The people only click what the UI offers; the browser may ask only this machine.
 * Screenshots (1366 x 768, deviceScaleFactor 2) go to <E2E_OUT_DIR>/inquiries.
 */
let stack: Stack;
let page: Page;
const external: string[] = [];
const pageErrors: string[] = [];
const SHOTS = `${SCRATCH}/inquiries`;
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, animations: "disabled" });

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

const finder = () => page.getByRole("dialog", { name: "Find an Account" });
const chip = (n: number) => page.getByRole("button", { name: new RegExp(`^Inquiry ${n}, `) });
const details = () => page.getByRole("button", { name: /^Customer Details · Protected/ });

async function askAboutAnotherAccount() {
  await page.getByRole("button", { name: "More Chat Actions" }).click();
  const item = page.getByRole("menuitem", { name: "Customer Asks About Another Account (Demo)" });
  await expect(item).toBeEnabled({ timeout: T });
  await item.click();
}

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  stack = await startStack();
  const ctx = await browser.newContext({ baseURL: MOODS_WEB, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2 });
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

test("Mei Ling: the presenter control sends her other line, Airis hints, Look Up finds a same-owner account and it joins as Inquiry 2", async () => {
  await select(page, MEI);
  await expect(chip(1)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Add Inquiry" })).toBeVisible();
  await expect(page.locator("section").filter({ has: details() }), "the Customer Details card is powder blue, not white").toHaveCSS("background-color", "rgb(220, 230, 245)");
  await expect(thread(page).getByText("Yes, still here.")).toBeVisible({ timeout: T });
  await askAboutAnotherAccount();
  await expect(thread(page).getByText(/can you check my other line, 012-000 4411/)).toBeVisible({ timeout: T });
  const hint = thread(page).getByRole("group", { name: "Airis Hint" });
  await expect(hint).toContainText("Airis: another account mentioned");
  await thread(page).evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await shot("01-hint");

  await hint.getByRole("button", { name: "Look Up" }).click();
  await expect(finder()).toBeVisible();
  await expect(finder().getByRole("textbox", { name: "Account to Find" })).toBeFocused();
  await expect(finder().getByRole("textbox", { name: "Account to Find" })).toHaveValue("012-000 4411");
  await expect(finder().getByRole("radiogroup", { name: "Search By" }).getByRole("radio", { name: "Phone" })).toBeChecked({ timeout: T });
  await expect(finder()).toContainText("Looks like a phone number, so Airis picked Phone.");
  await expect(finder().getByRole("heading", { name: "1 Match" })).toBeVisible();
  const card = finder().getByRole("region", { name: "Kirana Postpaid 98" });
  await expect(card).toContainText("Same Owner");
  await expect(card.getByRole("radiogroup", { name: "What Is It About?" }).getByRole("radio", { name: "Bill Query" })).toBeChecked();
  await expect(card).toContainText("Airis picked Bill Query from the message");
  await shot("02-find-an-account");

  await card.getByRole("button", { name: "Add as Inquiry 2" }).click();
  await expect(finder()).toHaveCount(0);
  await expect(chip(2)).toHaveAttribute("aria-pressed", "true", { timeout: T });
  await expect(chip(2)).toHaveAccessibleName(/Bill Query, Postpaid 98, Verify$/);
  await expect(chip(1)).toHaveAttribute("aria-pressed", "false");
  await expect(details()).toContainText("Kirana Postpaid 98");
  await expect(details()).toContainText("Not Verified");
  await expect(thread(page).getByText("Inquiry 2", { exact: true })).toBeVisible();
  await expect(airis(page).getByRole("region", { name: "Inquiry 2 · Verify First" })).toContainText("0 of 3");
  await shot("03-inquiry-2-added");

  // Selecting through the bar follows the API both ways.
  await chip(1).click();
  await expect(chip(1)).toHaveAttribute("aria-pressed", "true", { timeout: T });
  await expect(airis(page).getByRole("region", { name: /^Inquiry 2/ })).toHaveCount(0);
  await expect(details()).not.toContainText("Postpaid 98");
  await chip(2).click();
  await expect(chip(2)).toHaveAttribute("aria-pressed", "true", { timeout: T });
});

test("Mei Ling: reveal is denied on inquiry 2 until its checks pass, then shows the field for 3 seconds", async () => {
  await details().click();
  await page.getByRole("button", { name: "Show NRIC for three seconds" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Verify identity first" })).toBeVisible({ timeout: T });
  await shot("04-reveal-denied");

  const card = airis(page).getByRole("region", { name: "Inquiry 2 · Verify First" });
  await card.getByRole("button", { name: "Verify Identity" }).click();
  await expect(airis(page).getByRole("region", { name: "Inquiry 2 · Verified" })).toContainText("3 of 3", { timeout: 60_000 });
  const vcard = thread(page).getByRole("group", { name: "Identity Verification" }).filter({ hasText: "Inquiry 2" });
  await expect(vcard).toContainText("Verified (3/3)");
  expect(await thread(page).textContent()).not.toContain("[Answer");
  await expect(chip(2)).toHaveAccessibleName(/Verified$/);
  await expect(details()).toContainText("Verified");
  await expect(details()).not.toContainText("Not Verified");
  await expect(page.getByRole("status").filter({ hasText: "Verify identity first" }), "the denied-reveal note clears once inquiry 2 is verified").toHaveCount(0);

  await page.getByRole("button", { name: "Show NRIC for three seconds" }).click();
  await expect(page.getByRole("button", { name: "Show NRIC for three seconds" })).toHaveText("950611-19-5084", { timeout: T });
  await expect(page.getByText(/Hides in \d s/)).toBeVisible();
  await shot("05-inquiry-2-verified-reveal");
  await expect(page.getByRole("button", { name: "Show NRIC for three seconds" })).not.toHaveText("950611-19-5084", { timeout: 6000 });
});

test("Typed searches: each type chip, the type Airis detects, and No Match", async () => {
  await chip(1).click();
  await page.getByRole("button", { name: "Add Inquiry" }).click();
  const box = finder().getByRole("textbox", { name: "Account to Find" });
  await expect(box).toBeFocused();
  const types = finder().getByRole("radiogroup", { name: "Search By" });
  const samples: [string, string][] = [
    ["+60 14-000 7782", "Phone"],
    ["KM-30007782", "Account No."],
    ["780903-20-5517", "NRIC"],
    ["K00004120", "Passport"],
    ["lim.cheekeong@example.com", "Email"],
    ["DEMO-103655", "Ticket No."],
  ];
  for (const [q, label] of samples) {
    await box.fill(q);
    await box.press("Enter");
    await expect(types.getByRole("radio", { name: label, exact: true }), `${q} is detected as ${label}`).toBeChecked({ timeout: T });
    await expect(finder().getByRole("heading", { name: /^1 Match$/ })).toBeVisible();
  }
  // The ticket belongs to Mei Ling's own account, which is already in this chat.
  await expect(finder()).toContainText("Already in This Chat");
  await expect(finder().getByRole("button", { name: /^Go to Inquiry 1/ })).toBeVisible();
  // A passport search shows the account that holds it, with a different owner.
  await box.fill("K00004120");
  await box.press("Enter");
  await expect(finder()).toContainText("Kirana Postpaid 129");
  await expect(finder()).toContainText("Different Owner");
  await expect(finder()).toContainText("Different owner: the account holder must authorise before anything is shared.");
  await shot("06-different-owner-match");
  // A phone number nobody holds finds nothing.
  await box.fill("+60 19-000 9999");
  await box.press("Enter");
  await expect(finder().getByRole("heading", { name: "No Match" })).toBeVisible({ timeout: T });
  await expect(finder()).toContainText(/^.*No account on file matches that exactly/);
  await shot("07-no-match");
  await finder().getByRole("button", { name: "Search", exact: true }).click();
  await expect(finder().getByRole("heading", { name: "No Match" })).toBeVisible();
  // Escape closes the panel; so does the close button.
  await page.keyboard.press("Escape");
  await expect(finder()).toHaveCount(0);
  await page.getByRole("button", { name: "Add Inquiry" }).click();
  await finder().getByRole("button", { name: "Close Find an Account" }).click();
  await expect(finder()).toHaveCount(0);
});

test("Nadia: a different owner's account needs authorisation first, then checks, then it is verified", async () => {
  await select(page, NADIA);
  await expect(thread(page).getByText("Yes, I’m here.")).toBeVisible({ timeout: T });
  await askAboutAnotherAccount();
  const hint = thread(page).getByRole("group", { name: "Airis Hint" });
  await expect(hint).toBeVisible({ timeout: T });
  await hint.getByRole("button", { name: "Look Up" }).click();
  const card = finder().getByRole("region", { name: "Kirana Postpaid 68" });
  await expect(card).toContainText("Different Owner", { timeout: T });
  await expect(card).toContainText("Different owner: the account holder must authorise before anything is shared.");
  await expect(card.getByRole("radiogroup", { name: "What Is It About?" }).getByRole("radio", { name: "Roaming" })).toBeChecked();
  await card.getByRole("button", { name: "Add as Inquiry 2" }).click();
  await expect(chip(2)).toHaveAttribute("aria-pressed", "true", { timeout: T });
  await expect(chip(2)).toHaveAccessibleName(/Roaming, Postpaid 68, Authorise$/);

  const q = airis(page).getByRole("region", { name: "Inquiry 2 · Authorisation First" });
  await expect(q).toBeVisible();
  await expect(q.getByRole("button", { name: "Verify Identity" })).toHaveCount(0);
  await shot("08-authorisation-first");
  await q.getByRole("button", { name: "Request Authorisation" }).click();
  // The simulated account holder approves; the card moves on to the checks.
  const verify = airis(page).getByRole("region", { name: "Inquiry 2 · Verify First" });
  await expect(verify).toBeVisible({ timeout: 60_000 });
  await expect(chip(2)).toHaveAccessibleName(/Verify$/);
  // The Airis notes about the authorisation were for the agent only, so they sit in the middle, on neither side of the conversation
  const note = thread(page).locator('[data-airis-message="note"]').filter({ hasText: "Authorisation Requested" });
  await expect(note).toBeVisible({ timeout: T });
  const lane = (await thread(page).boundingBox())!;
  const box = (await note.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - (lane.x + lane.width / 2)), "the note is centred").toBeLessThan(20);
  await shot("09-authorised");
  await verify.getByRole("button", { name: "Verify Identity" }).click();
  await expect(airis(page).getByRole("region", { name: "Inquiry 2 · Verified" })).toContainText("3 of 3", { timeout: 60_000 });
  await expect(chip(2)).toHaveAccessibleName(/Verified$/);
  await shot("10-nadia-verified");
});

test("Nothing left this machine and the page threw no errors", async () => {
  expect(external).toEqual([]);
  expect(pageErrors).toEqual([]);
});
