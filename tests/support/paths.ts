import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

/** Loaded by Playwright as CommonJS, so __dirname is this folder. One output folder for the e2e suite and the backup video. Default <repo>/test-results/e2e; E2E_OUT_DIR overrides it. */
const repoRoot = resolve(__dirname, "..", "..");
export const OUT_DIR = process.env.E2E_OUT_DIR ? resolve(process.env.E2E_OUT_DIR) : join(repoRoot, "test-results", "e2e");
export const VIDEO_DIR = join(OUT_DIR, "backup-video");
mkdirSync(VIDEO_DIR, { recursive: true });
