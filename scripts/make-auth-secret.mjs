// Creates the secret that signs sign-in sessions (BETTER_AUTH_SECRET) and stores it in
// Cloudflare's secret store through wrangler. It is NEVER printed and never written to a file.
//
// Run once:  node scripts/make-auth-secret.mjs
// Running it again replaces the secret, which signs everyone out (they just sign in again).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

// 48 random bytes = 64 characters of entropy-rich text (Better Auth wants 32 or more).
const secret = randomBytes(48).toString("base64url");
execFileSync("npx", ["wrangler", "secret", "put", "BETTER_AUTH_SECRET", "--config", "worker/wrangler.toml"], {
  input: secret,
  stdio: ["pipe", "inherit", "inherit"],
  shell: true,
});
console.log("\nDone: BETTER_AUTH_SECRET is set. It was not printed anywhere.");
