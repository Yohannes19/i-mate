import { defineConfig } from "vitest/config";
import base from "./vite.config";

/** The LIVE evals: they call the real Gemini API, so they cost quota and need a key.
 * Run them with `node scripts/eval-gemini.mjs` (it asks for the key). Only the live file runs here. */
export default defineConfig({
  ...base,
  test: { environment: "node", include: ["evals/**/*.eval.ts"], testTimeout: 30 * 60_000, hookTimeout: 60_000 },
});
