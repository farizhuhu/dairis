import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { MEI, SCRATCH, T, action, airis, composer, goTo, select, thread } from "./helpers";
import { ARTIC_WEB, startStack, type Stack } from "./articulator-stack";

/**
 * Articulator AI: Writing for the Customer (docs/articulator.md section 4). Mei Ling's flow from the reader card to the
 * counts on Quality and ROI. Runs on its own stack (articulator-stack.ts). The agent only clicks what the UI offers; the browser
 * may ask only this machine. Screenshots (1366 x 768, deviceScaleFactor 2) go to <E2E_OUT_DIR>/articulator.
 */
let stack: Stack;
let page: Page;
const external: string[] = [];
const pageErrors: string[] = [];
const SHOTS = `${SCRATCH}/articulator`;
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, animations: "disabled" });

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

const strip = () => page.getByRole("group", { name: "Articulator AI" });
const card = () => airis(page).getByRole("region", { name: "How Mei Ling Reads" });
const styles = () => strip().getByRole("radiogroup", { name: "Writing Style" });
const scrollThread = () => thread(page).evaluate((el) => { el.scrollTop = el.scrollHeight; });

async function typeTechnicalReply() {
  await page.getByRole("button", { name: "More Chat Actions" }).click();
  await page.getByRole("menuitem", { name: "Agent Types a Technical Reply (Demo)" }).click();
  await expect(composer(page)).toHaveValue(/The OLT shows high optical attenuation on your ONT/);
}

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  stack = await startStack();
  const ctx = await browser.newContext({ baseURL: ARTIC_WEB, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2 });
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

test("Mei Ling: the reader card, the agent's first reply, then the presenter control fills the technical draft", async () => {
  await select(page, MEI);
  await expect(thread(page).getByText("Yes, still here.")).toBeVisible({ timeout: T });
  await expect(card()).toBeVisible({ timeout: T });
  await expect(card().getByRole("heading", { name: "How Mei Ling Reads" })).toBeVisible();
  await expect(card()).toContainText("Everyday · No tech terms");
  await expect(card()).toContainText("Frustrated · Start with a sorry");
  await expect(card()).toContainText("From 2 messages");
  await expect(card()).not.toContainText("Replies Understood");
  await expect(airis(page).locator("section").first(), "the reader card sits at the top of the Airis column").toHaveAttribute("aria-label", "How Mei Ling Reads");
  await shot("01-reader-card");

  // The agent sends the step's suggested reply, so the scripted "OK. It happens around 8 pm every night." arrives.
  await action(page, "Use Suggested Reply").click();
  await expect(thread(page).getByText("OK. It happens around 8 pm every night.")).toBeVisible({ timeout: 60_000 });
  await expect(card()).toContainText("Neutral · Keep it friendly", { timeout: T });
  await expect(card()).toContainText("1 of 1", { timeout: T });

  await typeTechnicalReply();
  await expect(strip()).toContainText("Hard to Follow for Mei Ling", { timeout: T });
  await expect(strip()).toContainText("may confuse Mei Ling");
  for (const w of ["ONT", "OLT", "optical attenuation", "FTTH"]) await expect(strip().getByText(`“${w}”`, { exact: true }), `${w} is flagged`).toBeVisible();
  await expect(styles().getByRole("radio")).toHaveText(["Simpler", "Warmer", "Shorter", "Bahasa Malaysia"]);
  await expect(styles().getByRole("radio", { name: "Simpler" })).toBeChecked();
  await expect(strip()).toContainText("Suggested · Simpler");
  await expect(strip()).toContainText("Our test shows your fibre signal gets weak every evening");
  await shot("02-hard-to-follow");
});

test("Chips switch the suggestion; Use This Version fills the reply box and the strip turns Easy", async () => {
  await styles().getByRole("radio", { name: "Bahasa Malaysia" }).click();
  await expect(styles().getByRole("radio", { name: "Bahasa Malaysia" })).toBeChecked();
  await expect(strip()).toContainText("Suggested · Bahasa Malaysia");
  await expect(strip()).toContainText("Maaf atas kesulitan ini, Mei Ling.");
  await styles().getByRole("radio", { name: "Shorter" }).click();
  await expect(strip()).toContainText("Your fibre signal drops every evening.");
  await shot("03-chip-shorter");
  await styles().getByRole("radio", { name: "Simpler" }).click();
  await strip().getByRole("button", { name: "Use This Version" }).click();
  await expect(composer(page)).toHaveValue(/Our test shows your fibre signal gets weak every evening/);
  await expect(strip()).toContainText("Easy for Mei Ling", { timeout: T });
  await expect(strip()).toContainText("Plain words, short and warm. Matches how Mei Ling writes.");
  await expect(strip().getByRole("radiogroup")).toHaveCount(0);
  await shot("04-easy");
});

test("Use the presenter control again, Keep Mine and Send", async () => {
  await typeTechnicalReply();
  await expect(strip()).toContainText("Hard to Follow for Mei Ling", { timeout: T });
  await strip().getByRole("button", { name: "Keep Mine" }).click();
  await expect(strip()).toHaveCount(0);
  await action(page, "Send").click();
  await expect(thread(page).getByText(/The OLT shows high optical attenuation on your ONT/)).toBeVisible({ timeout: T });
  await expect(composer(page)).toHaveValue("");
});

test("The customer asks what an ONT is: Not Understood, the hint names ONT, and the card shows Lowered and the note", async () => {
  await expect(thread(page).getByText("Sorry, what is an ONT? I don’t understand.")).toBeVisible({ timeout: 60_000 });
  await expect(thread(page).getByText("Not Understood", { exact: true })).toBeVisible({ timeout: T });
  const hint = thread(page).getByRole("group", { name: "Airis Hint" });
  await expect(hint).toContainText("Airis: Mei Ling didn’t follow “ONT”");
  await expect(card()).toContainText(/Very simple · No tech words at all/, { timeout: T });
  await expect(card()).toContainText(/Lowered \d{1,2}:\d{2}/);
  await expect(card()).toContainText("Mei Ling asked “Sorry, what is an ONT?”, so Airis now flags any tech word.");
  await expect(card()).toContainText("1 of 2");
  await scrollThread();
  await shot("05-not-understood");
});

test("Explain Simply, then Send: the tag reads Adjusted by Articulator AI, and the scripted reply shows Understood", async () => {
  await thread(page).getByRole("group", { name: "Airis Hint" }).getByRole("button", { name: "Explain Simply" }).click();
  await expect(composer(page)).toHaveValue(/Sorry, my mistake, Mei Ling\. The ONT is the white fibre box/);
  // The explanation names the ONT on purpose: Airis never flags its own words, so the strip reads Easy and offers nothing.
  await expect(strip()).toContainText("Easy for Mei Ling", { timeout: T });
  await expect(strip().getByRole("radiogroup")).toHaveCount(0);
  await shot("06-explain-simply");
  await action(page, "Send").click();
  await expect(thread(page).getByText("Chiew · Adjusted by Articulator AI")).toBeVisible({ timeout: T });
  await expect(thread(page).getByText("Finally. Thank you for not making me explain it all again.")).toBeVisible({ timeout: 60_000 });
  await expect(thread(page).getByText("Understood", { exact: true })).toHaveCount(2, { timeout: T });
  await expect(thread(page).getByText("Not Understood", { exact: true })).toHaveCount(1);
  await scrollThread();
  await shot("07-explained");
});

test("The card reads 2 of 3, and Quality and ROI shows the Articulator AI counts", async () => {
  await expect(card()).toContainText("Replies Understood");
  await expect(card().getByText("2 of 3", { exact: true })).toBeVisible({ timeout: T });
  await shot("08-card-after");

  await goTo(page, "Quality and ROI");
  const q = page.getByRole("region", { name: "Articulator AI" });
  await expect(q).toBeVisible({ timeout: T });
  const count = (label: string) => q.locator(".tile").filter({ hasText: label }).locator("strong");
  await expect(count("Drafts Flagged")).toHaveText("1", { timeout: T });
  await expect(count("Versions Used")).toHaveText("1");
  await expect(count("Kept as Written")).toHaveText("1");
  await expect(count("Replies Understood")).toHaveText("2");
  await expect(count("Replies Not Understood")).toHaveText("1");
  await expect(count("Explained Simply")).toHaveText("1");
  await q.scrollIntoViewIfNeeded();
  await shot("09-quality-counts");
});

test("A blocked draft shows no Easy verdict, and the block goes away when the agent edits the box", async () => {
  await goTo(page, "Workbench");
  await select(page, MEI);
  const rude = "That's your problem, not ours.";
  const blocked = page.getByRole("alert").filter({ hasText: "Message Blocked" });
  await composer(page).fill(rude);
  // The strip is asked about the draft first, so the contradiction would show here if it were not hidden.
  await expect(strip()).toContainText(/for Mei Ling/, { timeout: T });
  await expect(action(page, "Send")).toBeEnabled({ timeout: 60_000 });
  await action(page, "Send").click();
  await expect(blocked).toBeVisible({ timeout: T });
  await expect(blocked).toContainText("Use Rewrite");
  await expect(strip(), "no Easy verdict beside a Message Blocked panel").toHaveCount(0);
  await expect(page.getByText(/Easy for Mei Ling/)).toHaveCount(0);
  await shot("10-blocked-no-strip");
  // Editing the box to other text removes the stale block at once.
  await composer(page).fill("Let me look into this for you, Mei Ling.");
  await expect(blocked).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Use Rewrite" })).toHaveCount(0);
  await expect(strip()).toContainText(/for Mei Ling/, { timeout: T });
  await composer(page).fill("");
});

test("Nothing left this machine and the page threw no errors", async () => {
  expect(external).toEqual([]);
  expect(pageErrors).toEqual([]);
});
