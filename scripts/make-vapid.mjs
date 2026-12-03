// Generates the server's push identity (VAPID keys) and the pairing code.
//
// - The PUBLIC key is safe to share: it goes in worker/wrangler.toml and the app.
// - The PRIVATE key and the pairing code are secrets. This script writes them to
//   Cloudflare's secret store through wrangler and never prints the private key.
// - The pairing code is printed ONCE, because you must type it into the app.
//
// Run:  node scripts/make-vapid.mjs
import { execFileSync } from "node:child_process";
import { randomBytes, webcrypto } from "node:crypto";

const b64url = (bytes) => Buffer.from(bytes).toString("base64url");
const pair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const privateJwk = JSON.stringify(await webcrypto.subtle.exportKey("jwk", pair.privateKey));
const publicKey = b64url(new Uint8Array(await webcrypto.subtle.exportKey("raw", pair.publicKey)));
// 20 random bytes, grouped so it is easy to type on a phone.
const pairingCode = b64url(randomBytes(20)).match(/.{1,5}/g).join("-");

function putSecret(name, value) {
  execFileSync("npx", ["wrangler", "secret", "put", name, "--config", "worker/wrangler.toml"], {
    input: value, stdio: ["pipe", "inherit", "inherit"], shell: true,
  });
}
putSecret("VAPID_PRIVATE_JWK", privateJwk);
putSecret("PAIRING_CODE", pairingCode);

console.log("\nPUBLIC KEY (put this in worker/wrangler.toml as VAPID_PUBLIC_KEY):\n" + publicKey);
console.log("\nPAIRING CODE (save it in your password manager; you type it once per device):\n" + pairingCode + "\n");
