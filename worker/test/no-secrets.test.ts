import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** A secret pasted into a tracked file is the easiest way to leak one (it happened once, in
 * wrangler.toml). This reads every source and config file and fails on anything shaped like a
 * real key, so the mistake is caught by `npm test` before it can be committed. */

const ROOT = new URL("../../", import.meta.url);
const SKIP = new Set(["node_modules", ".git", "dist", ".wrangler", "test-results", "playwright-report", ".claude"]);
const TEXT = /\.(ts|tsx|js|mjs|json|toml|md|html|css|sql|yml|yaml|env|txt)$/i;

const PATTERNS: [string, RegExp][] = [
  ["a Google API key", /AIza[0-9A-Za-z_-]{35}/],
  ["an Anthropic or OpenAI style key", /\bsk-[A-Za-z0-9_-]{32,}/],
  ["a private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a JWK private component (\"d\")", /"d"\s*:\s*"[A-Za-z0-9_-]{40,}"/],
  ["a Cloudflare API token assignment", /CLOUDFLARE_API_TOKEN\s*=\s*\S{20,}/],
  ["a bare KEY=value secret line in config", /^\s*(GEMINI_API_KEY|ANTHROPIC_API_KEY|BETTER_AUTH_SECRET|PAIRING_CODE|VAPID_PRIVATE_JWK)\s*=\s*[^\s#]{8,}/m],
];

function* files(dir: URL): Generator<URL> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const url = new URL(name, dir);
    const stats = statSync(url);
    if (stats.isDirectory()) yield* files(new URL(`${name}/`, dir));
    else if (TEXT.test(name) && stats.size < 2_000_000 && name !== "no-secrets.test.ts") yield url; // (this file holds sample keys on purpose)
  }
}

describe("secrets stay out of the repository", () => {
  it("no file looks like it contains a real key", () => {
    const found: string[] = [];
    for (const file of files(ROOT)) {
      const text = readFileSync(file, "utf8");
      for (const [what, pattern] of PATTERNS) {
        if (pattern.test(text)) found.push(`${file.pathname.split("/personalos/")[1] ?? file.pathname}: looks like ${what}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("the check itself works: it recognises each kind of key", () => {
    const fakeGoogle = "AIza" + "x".repeat(35);
    const samples: Record<string, string> = {
      "a Google API key": `GEMINI = ${fakeGoogle}`,
      "an Anthropic or OpenAI style key": "sk-" + "a".repeat(40),
      "a private key block": "-----BEGIN PRIVATE KEY-----",
      "a bare KEY=value secret line in config": "GEMINI_API_KEY=abcdefghijkl",
    };
    for (const [what, sample] of Object.entries(samples)) {
      const hit = PATTERNS.find(([name]) => name === what)![1];
      expect(hit.test(sample), what).toBe(true);
    }
  });
});
