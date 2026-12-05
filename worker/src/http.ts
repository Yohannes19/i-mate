/** Small HTTP helpers: JSON responses, errors with a status, CORS. */

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function json(body: unknown, status = 200, extra: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

const MAX_BODY_BYTES = 4096;

/** Read a JSON body, refusing anything large or malformed (a reminder is tiny; the
 * AI question, which carries a summary of the person's modules, is allowed more). */
export async function readJson(request: Request, maxChars = MAX_BODY_BYTES): Promise<unknown> {
  // Refuse on the declared size first, so a huge body is never read into memory.
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxChars * 4) throw new HttpError(413, "That request is too large.");
  const text = await request.text();
  if (text.length > maxChars) throw new HttpError(413, "That request is too large.");
  if (text === "") return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "The request body isn't valid JSON.");
  }
}

/** Browsers only let a website call this API if it answers with that website's own
 * address. Only the listed addresses get that; everything else is refused by the browser. */
export function corsHeaders(request: Request, allowed: string): Record<string, string> {
  const origin = request.headers.get("origin");
  const list = allowed.split(",").map((o) => o.trim()).filter(Boolean);
  if (!origin || !list.includes(origin)) return { vary: "origin" };
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
    "access-control-allow-headers": "authorization, content-type, x-device-id, x-invite-code",
    // The browser may only read the sign-in token from this header if we say so.
    "access-control-expose-headers": "set-auth-token",
    "access-control-max-age": "86400",
    vary: "origin",
  };
}
