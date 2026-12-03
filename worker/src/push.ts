import { bytesToBase64Url } from "./auth";

/** Web Push without a payload.
 *
 * The push carries NO text. It only wakes the phone, and the phone then fetches what
 * to show from this server. That keeps reminder text away from Apple's and Google's
 * push services, and avoids message encryption. We prove who we are with a VAPID
 * token (RFC 8292): a short-lived JWT signed with our private key. */

export interface Vapid {
  publicKey: string; // base64url of the uncompressed P-256 point
  privateJwk: string; // JSON
  subject: string;
}

export type PushResult = "sent" | "gone" | "failed";

const encoder = new TextEncoder();
const base64Url = (text: string) => bytesToBase64Url(encoder.encode(text));

export async function createVapidJwt(audience: string, vapid: Vapid, now: number): Promise<string> {
  const header = base64Url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = base64Url(
    JSON.stringify({
      aud: audience,
      exp: Math.floor(now / 1000) + 12 * 3600, // push services reject tokens valid > 24 h
      sub: vapid.subject,
    }),
  );
  const key = await crypto.subtle.importKey(
    "jwk",
    JSON.parse(vapid.privateJwk),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  // WebCrypto already returns the raw r||s form that JWT's ES256 requires.
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    encoder.encode(`${header}.${claims}`),
  );
  return `${header}.${claims}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

/** Wake one device. 404 and 410 mean the subscription is gone (app uninstalled,
 * permission revoked): the caller should forget the endpoint. */
export async function sendPush(
  endpoint: string,
  vapid: Vapid,
  now: number,
  fetchFn: typeof fetch = fetch,
): Promise<PushResult> {
  let audience: string;
  try {
    audience = new URL(endpoint).origin;
  } catch {
    return "gone"; // not even an address: it can never work
  }
  try {
    const jwt = await createVapidJwt(audience, vapid, now);
    const response = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
        ttl: "3600", // if the phone is off, keep trying for an hour, then drop it
        urgency: "high", // a reminder is time-sensitive
        "content-length": "0",
      },
    });
    if (response.status === 404 || response.status === 410) return "gone";
    return response.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
