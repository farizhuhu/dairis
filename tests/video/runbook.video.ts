import { expect, test, type Page } from "@playwright/test";
import { VIDEO_DIR } from "../support/paths";
import { JASON, MEI, NADIA, PRIYA, T, airis, clickAction, closeWith, goTo, openCustomerDetails, row, select, thread } from "../e2e/helpers";

/**
 * Backup video: the 10-minute Demo-Day Runbook, recorded at 1440 x 900 on the Mock provider with deliberate pauses.
 * Opt in with RECORD_VIDEO=1 (pnpm e2e:video). Not part of pnpm e2e. The .webm is saved to backup-video inside the e2e output folder (E2E_OUT_DIR, default test-results/e2e).
 * A purple dot follows the pointer and a caption names each runbook step; both exist only on the page being filmed.
 */
const OUT = VIDEO_DIR;
const started = Date.now();
const stamp = () => `${Math.floor((Date.now() - started) / 60000)}:${String(Math.floor(((Date.now() - started) / 1000) % 60)).padStart(2, "0")}`;

/** Pauses are scaled by VIDEO_PACE (default 3.2) so the run lasts about the 10 minutes of the runbook and a person can follow it. */
const PACE = Number(process.env.VIDEO_PACE ?? 3.2);
const beat = (page: Page, ms = 2500) => page.waitForTimeout(Math.round(ms * PACE));

async function caption(page: Page, text: string) {
  console.log(`[${stamp()}] ${text}`);
  await page.evaluate((t) => {
    let el = document.getElementById("video-caption");
    if (!el) {
      el = document.createElement("div");
      el.id = "video-caption";
      el.setAttribute("aria-hidden", "true");
      el.style.cssText = "position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:99999;background:#5D3FD3;color:#fff;font:600 18px 'Source Sans Pro',sans-serif;padding:10px 22px;border-radius:999px;box-shadow:0 6px 20px rgba(32,20,90,.35);pointer-events:none;max-width:1100px;text-align:center";
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
}

test("Demo-Day Runbook, recorded", async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener("DOMContentLoaded", () => {
      const dot = document.createElement("div");
      dot.setAttribute("aria-hidden", "true");
      dot.style.cssText = "position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(93,63,211,.55);border:2px solid #5D3FD3;z-index:99998;pointer-events:none;transition:transform .35s ease-out";
      document.body.appendChild(dot);
      window.addEventListener("mousemove", (e) => { dot.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; }, true);
    });
  });
  test.setTimeout(1_500_000);

  // ---- Login, choose Simulator (0:30)
  await page.goto("/");
  await caption(page, "Login: choose Simulator. Live Production stays disabled until approved");
  await beat(page, 5000);
  await page.getByRole("button", { name: "Simulator", exact: true }).click();
  await beat(page, 3000);
  await page.getByRole("button", { name: "Enter the Simulator" }).click();
  await expect(page.getByRole("heading", { name: "My Chats" })).toBeVisible({ timeout: T });
  await caption(page, "Agent Workbench: Chiew is offline, the inbox is empty");
  await beat(page, 4000);

  // ---- Go Available, three chats arrive, Pulse Check greets as Chiew (1:00)
  await caption(page, "Chiew goes Available: three chats arrive, the fourth waits");
  await page.getByRole("button", { name: /Go Available/ }).click();
  await expect(row(page, NADIA)).toBeVisible({ timeout: T });
  await beat(page, 2000);
  await select(page, NADIA);
  await caption(page, "Pulse Check: Airis greets the customer as Chiew, with no agent action");
  await expect(thread(page).getByText(/I’m Chiew from Kirana Mobile/).first()).toBeVisible({ timeout: T });
  await beat(page, 5000);
  await expect(page.getByText("Using 3 of 3 chat slots")).toBeVisible({ timeout: 40_000 });
  await expect(row(page, PRIYA)).toContainText("Waiting for a free slot", { timeout: 20_000 });
  await caption(page, "Three of three slots in use; the fourth customer is kept warm");
  await beat(page, 5000);

  // ---- Nadia: summary, verification, blocked promise and rewrite (2:00)
  await select(page, NADIA);
  await caption(page, "Nadia: handover summary and Case Check, a new case with reasons and confidence");
  await expect(airis(page).getByText(/Case Check · New Case/)).toBeVisible({ timeout: T });
  await beat(page, 6000);
  await caption(page, "Identity is protected: the NRIC stays masked until verification");
  await openCustomerDetails(page);
  const nric = page.getByRole("button", { name: "Show NRIC for three seconds" });
  await nric.click();
  await beat(page, 3500);
  await clickAction(page, "Verify Identity");
  await expect(airis(page).getByText(/Verified by Airis/)).toBeVisible({ timeout: T });
  await caption(page, "Verified by Airis. A reveal shows for 3 seconds and is audited");
  await beat(page, 2500);
  await nric.click();
  await beat(page, 4500);
  await clickAction(page, "Use Suggested Reply");
  await caption(page, "The agent drafts a reply that promises something Airis cannot confirm");
  await beat(page, 4000);
  await clickAction(page, "Send");
  const alert = page.getByRole("alert").filter({ hasText: "Message Blocked" });
  await expect(alert).toBeVisible({ timeout: T });
  await caption(page, "Blocked before it reaches the customer, with the reason and a rewrite");
  await beat(page, 8000);
  await caption(page, "Use Rewrite puts the rewrite in the composer and Airis checks it before Send");
  await page.getByRole("button", { name: "Use Rewrite", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Reply" })).toHaveValue(/Asia Roam is RM 38 for 7 days/);
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeEnabled({ timeout: T });
  await beat(page, 3000);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(thread(page).getByText(/Asia Roam is RM 38 for 7 days/).first()).toBeVisible({ timeout: T });
  await beat(page, 4000);
  await caption(page, "Resolved: the case closes and Caira sends the survey");
  await closeWith(page, "Resolved");
  await expect(airis(page).getByText("Chat Closed", { exact: true })).toBeVisible({ timeout: T });
  await beat(page, 5000);

  // ---- Mei Ling: four channels and the reopened verdict (1:30)
  await select(page, MEI);
  await caption(page, "Mei Ling: five contacts on four channels, a reopened case at 96% confidence");
  await expect(airis(page).getByText(/Case Check · Reopened Case/)).toBeVisible({ timeout: T });
  await beat(page, 7000);
  await clickAction(page, "Use Suggested Reply");
  await beat(page, 2500);
  await clickAction(page, "Send");
  await expect(thread(page).getByText(/booked a technician for tomorrow/)).toBeVisible({ timeout: T });
  await beat(page, 3500);
  await caption(page, "The case stays open, so Caira holds the survey");
  await closeWith(page, "Pending Technician");
  await expect(airis(page).getByText("Chat Closed", { exact: true })).toBeVisible({ timeout: T });
  await expect(airis(page).getByText(/Held/).first()).toBeVisible();
  await beat(page, 6000);

  // ---- Jason: two warnings, closure, supervisor alert (1:30)
  await select(page, JASON);
  await caption(page, "Jason: a follow-up on an open case, and the customer turns abusive");
  await expect(airis(page).getByText(/Case Check · Follow-Up on Open Case/i)).toBeVisible({ timeout: T });
  await beat(page, 4000);
  await clickAction(page, "Send");
  await expect(thread(page).getByText(/This is a first reminder/)).toBeVisible({ timeout: T });
  await caption(page, "Warning 1 of 2, sent by Airis so the agent does not have to");
  await beat(page, 5000);
  await expect(thread(page).getByText(/final reminder/)).toBeVisible({ timeout: T });
  await caption(page, "Warning 2 of 2, and the supervisor is alerted");
  await expect(airis(page).getByText("Supervisor Alerted", { exact: true })).toBeVisible({ timeout: T });
  await beat(page, 5000);
  await expect(thread(page).getByText(/closing this chat now under our respectful communication policy/)).toBeVisible({ timeout: T });
  await expect(airis(page).getByText(/INC-\d{4}-\d{4}/).first()).toBeVisible({ timeout: T });
  await caption(page, "Polite closure under policy, incident logged, support card for the agent");
  await beat(page, 8000);

  // ---- Caira: read the mailbox, evaluation with escalation and approval (1:30)
  await goTo(page, "Caira Survey Insights");
  await caption(page, "Caira Survey Insights: Nadia's survey was sent; Mei Ling's and Jason's are held");
  await expect(page.getByRole("navigation", { name: "Survey mailbox" })).toBeVisible({ timeout: T });
  const mailRow = (re: RegExp) => page.getByRole("navigation", { name: "Survey mailbox" }).getByRole("button").filter({ hasText: re });
  await mailRow(/Nadia/).first().click();
  await beat(page, 5000);
  await caption(page, "Read Mailbox: the survey reply is read from the survey mailbox");
  const read = page.getByRole("button", { name: "Read Mailbox", exact: true });
  await expect(read).toBeEnabled({ timeout: T });
  await beat(page, 2000);
  await read.click();
  await expect(page.getByRole("status", { name: "What the Mailbox Read Found" })).toContainText("Insight created", { timeout: T });
  await beat(page, 6000);
  await caption(page, "Farid: low confidence twice, so the finding reached a human reviewer");
  await mailRow(/Farid/).click();
  await beat(page, 8000);
  await caption(page, "Mei Ling: the goodwill credit is blocked until a person approves it");
  await mailRow(/Mei Ling/).filter({ hasText: /Live Chat/ }).click();
  await beat(page, 7000);
  await page.getByRole("button", { name: "Approve Recommendation", exact: true }).click();
  await expect(page.getByText(/Approved .* · Audit /)).toBeVisible({ timeout: T });
  await caption(page, "Approved by Chiew; the approver and time are in the audit record");
  await beat(page, 7000);

  // ---- Quality and ROI: coverage, cost per evaluation on the judges' own QA cost, one override (1:30)
  await goTo(page, "Quality and ROI");
  await caption(page, "Quality and ROI: 100% coverage, and the AI spend behind it");
  await expect(page.getByRole("heading", { name: "AI Spend This Month" })).toBeVisible({ timeout: T });
  await beat(page, 7000);
  await caption(page, "The judges' own QA cost per person: cost per evaluation recalculates");
  const qa = page.getByLabel("QA Cost per Person per Month");
  await qa.click();
  await qa.fill("6000");
  await expect(page.getByRole("row", { name: /Cost per evaluation/ })).toContainText("RM 45.00", { timeout: T });
  await beat(page, 7000);
  await page.getByRole("tab", { name: "Post-Call Voice Evaluation", exact: true }).click();
  await caption(page, "Post-call voice evaluation: choose a criterion to see its evidence in the call");
  await expect(page.getByLabel("83 of 100")).toBeVisible({ timeout: T });
  await beat(page, 4000);
  await page.getByRole("button", { name: /^Greeting and Identification/ }).click();
  await beat(page, 3500);
  await page.getByRole("button", { name: /^Commitments Kept/ }).click();
  await beat(page, 5000);
  await page.getByRole("tab", { name: "QA Calibration and Coaching", exact: true }).click();
  await caption(page, "One override: the reviewer corrects Airis and the counts change");
  const r302 = page.locator('[data-review="EV-88302"]');
  await expect(r302).toBeVisible({ timeout: T });
  await beat(page, 5000);
  await r302.getByRole("button", { name: /^Override: Verified by OTP/ }).click();
  await expect(r302.getByRole("status")).toContainText("Rubric Proposal Created", { timeout: T });
  await beat(page, 8000);

  // ---- Close on the API bar (0:30)
  await caption(page, "Every screen shows the last API call: this is the contract that can later point at Daisy");
  await page.getByText("Airis API", { exact: true }).hover();
  await beat(page, 7000);

  console.log(`[${stamp()}] recording complete`);
  await page.close();
  await page.video()!.saveAs(`${OUT}/airis-with-daisy-demo-backup.webm`);
});
