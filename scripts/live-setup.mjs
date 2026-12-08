#!/usr/bin/env node
/**
 * pnpm live:setup: sets the Live sign-in (docs/live-ewallet.md section 1).
 * Asks for a username, then a password twice (typing is hidden), and writes LIVE_PRODUCTION_ENABLED=true, LIVE_USERNAME and
 * LIVE_PASSWORD_HASH into .env, keeping every other line. Only a scrypt hash is stored: the password is never written or printed.
 *
 * With stdin that is not a terminal (a test, a pipe) it reads three lines instead: username, password, password again.
 * `--env <file>` writes to another file than ./.env.
 */
import { randomBytes, scryptSync } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const MIN_PASSWORD = 8;
const args = process.argv.slice(2);
const envPath = args.includes("--env") ? args[args.indexOf("--env") + 1] : ".env";

/** scrypt$<saltHex>$<hashHex> (N 16384, r 8, p 1, key length 32, salt 16 bytes): the format apps/api/src/auth/livePassword.ts checks. */
export function hashPassword(password, salt = randomBytes(16)) {
  return `scrypt$${salt.toString("hex")}$${scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString("hex")}`;
}

/** Sets KEY=value lines in an .env text: an existing line is replaced in place, a missing one is added at the end. Everything else is kept as it is. */
export function setEnvValues(text, values) {
  const lines = text === "" ? [] : text.replace(/\n$/, "").split("\n");
  for (const [key, value] of Object.entries(values)) {
    const i = lines.findIndex((l) => new RegExp(`^\\s*${key}\\s*=`).test(l));
    if (i >= 0) lines[i] = `${key}=${value}`;
    else lines.push(`${key}=${value}`);
  }
  return `${lines.join("\n")}\n`;
}

/** Reads one line from a terminal without echoing it. */
function askHidden(prompt) {
  return new Promise((resolve, reject) => {
    process.stdout.write(prompt);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const done = (fn, arg) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      process.stdout.write("\n");
      fn(arg);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") return done(resolve, value);
        if (ch === "\u0003") return done(reject, new Error("Cancelled."));
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else if (ch >= " ") value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

const askVisible = (prompt) =>
  new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, (a) => {
      rl.close();
      resolve(a);
    });
  });

async function readAnswers() {
  if (process.stdin.isTTY) {
    const username = (await askVisible("Live username: ")).trim();
    const password = await askHidden("Live password (typing is hidden): ");
    const again = await askHidden("Type the password again: ");
    return { username, password, again };
  }
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const [username = "", password = "", again = ""] = Buffer.concat(chunks).toString("utf8").split(/\r?\n/);
  return { username: username.trim(), password, again };
}

const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { username, password, again } = await readAnswers().catch((e) => fail(e.message));
  if (!username) fail("The username cannot be empty. Nothing was saved.");
  if (/[\s#"'=]/.test(username)) fail("The username cannot contain spaces or the characters # \" ' =. Nothing was saved.");
  if (password.length < MIN_PASSWORD) fail(`The password needs at least ${MIN_PASSWORD} characters. Nothing was saved.`);
  if (password !== again) fail("The two passwords do not match. Nothing was saved.");

  if (!existsSync(envPath) && envPath === ".env" && existsSync(".env.example")) copyFileSync(".env.example", envPath);
  const before = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  const after = setEnvValues(before, { LIVE_PRODUCTION_ENABLED: "true", LIVE_USERNAME: username, LIVE_PASSWORD_HASH: hashPassword(password) });
  writeFileSync(envPath, after, { mode: 0o600 });
  try {
    chmodSync(envPath, 0o600);
  } catch {
    // not supported on this system: the file is still written
  }
  console.log(`Live sign-in saved to ${envPath}.`);
  console.log(`  Username: ${username}`);
  console.log("  Only a hash of the password was saved. The password itself is not stored anywhere.");
  console.log("Next: run pnpm demo, choose Live Production on the sign-in page and sign in.");
}
