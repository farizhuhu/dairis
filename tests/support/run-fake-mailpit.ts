import { startFakeMailpit } from "./fake-mailpit";

/**
 * Runs the fake Mailpit as a stand-alone process for the Playwright stack.
 * SMTP and HTTP ports come from FAKE_MAILPIT_SMTP and FAKE_MAILPIT_HTTP (defaults 1125 and 8125).
 */
async function main() {
  const mp = await startFakeMailpit({ smtp: Number(process.env.FAKE_MAILPIT_SMTP ?? 1125), api: Number(process.env.FAKE_MAILPIT_HTTP ?? 8125) });
  console.log(`Fake Mailpit: SMTP ${mp.smtpPort}, API ${mp.apiUrl}`);
  const stop = () => void mp.stop().finally(() => process.exit(0));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
void main();
