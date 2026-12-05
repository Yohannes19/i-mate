import { answerQuestion, type AiClient, anthropicClient } from "./ai";
import { authenticate, registerDevice } from "./auth";
import type { Env, ExecutionContext, ScheduledController } from "./env";
import { corsHeaders, HttpError, json, readJson } from "./http";
import { sendPush, type Vapid } from "./push";
import {
  claimInbox,
  deleteReminder,
  fireDue,
  purgeOldNotifications,
  queueNotification,
  upsertReminder,
  validateId,
  validateReminder,
} from "./reminders";

function vapidOf(env: Env): Vapid {
  return { publicKey: env.VAPID_PUBLIC_KEY, privateJwk: env.VAPID_PRIVATE_JWK, subject: env.VAPID_SUBJECT };
}

/** Route one request. Kept separate from `export default` so tests can call it. */
export async function handle(
  request: Request,
  env: Env,
  now = Date.now(),
  deps: { makeAiClient?: (apiKey: string) => AiClient } = {},
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const db = env.DB;

  if (method === "OPTIONS") return new Response(null, { status: 204 });

  // Public: the phone needs the public key to subscribe, and a way to pair.
  if (method === "GET" && path === "/v1/config") return json({ vapidPublicKey: env.VAPID_PUBLIC_KEY });
  if (method === "POST" && path === "/v1/register") {
    const body = (await readJson(request)) as { pairingCode?: unknown };
    return json(await registerDevice(db, env, body.pairingCode, now), 201);
  }

  // Everything below needs a paired device.
  const device = await authenticate(db, request, now);

  if (method === "PUT" && path === "/v1/push-subscription") {
    const { endpoint } = (await readJson(request)) as { endpoint?: unknown };
    if (typeof endpoint !== "string" || !/^https:\/\//.test(endpoint) || endpoint.length > 2048) {
      throw new HttpError(422, "That push address isn't valid.");
    }
    await db.prepare("UPDATE devices SET push_endpoint = ? WHERE id = ?").bind(endpoint, device.id).run();
    return json({ ok: true });
  }
  if (method === "DELETE" && path === "/v1/push-subscription") {
    await db.prepare("UPDATE devices SET push_endpoint = NULL WHERE id = ?").bind(device.id).run();
    return json({ ok: true });
  }

  const reminder = /^\/v1\/reminders\/([^/]+)$/.exec(path);
  if (reminder && method === "PUT") {
    const id = validateId(reminder[1]);
    await upsertReminder(db, device.id, id, validateReminder(await readJson(request), now), now);
    return json({ ok: true });
  }
  if (reminder && method === "DELETE") {
    await deleteReminder(db, device.id, validateId(reminder[1]));
    return json({ ok: true });
  }

  if (method === "POST" && path === "/v1/inbox/claim") {
    return json({ items: await claimInbox(db, device.id, now) });
  }

  // "Send me a test": the whole chain, end to end, on demand.
  if (method === "POST" && path === "/v1/test-push") {
    if (!device.push_endpoint) throw new HttpError(409, "Turn on notifications on this device first.");
    await queueNotification(db, device.id, "Test: notifications are working.", now);
    const result = await sendPush(device.push_endpoint, vapidOf(env), now);
    if (result === "gone") {
      await db.prepare("UPDATE devices SET push_endpoint = NULL WHERE id = ?").bind(device.id).run();
      throw new HttpError(410, "This device's notification permission has expired. Turn them on again.");
    }
    return json({ result });
  }

  // "Ask Claude": a question plus a summary of the person's modules (see ai.ts).
  if (method === "POST" && path === "/v1/ai/ask") {
    const body = await readJson(request, 12_000);
    return json(await answerQuestion(env, db, device.id, body, now, deps.makeAiClient ?? anthropicClient));
  }

  throw new HttpError(404, "Not found.");
}

async function respond(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env.ALLOWED_ORIGINS);
  let response: Response;
  try {
    response = await handle(request, env);
  } catch (error) {
    if (error instanceof HttpError) {
      response = json({ error: error.message }, error.status);
    } else {
      console.error("unhandled error", error);
      response = json({ error: "Something went wrong on the server." }, 500);
    }
  }
  const out = new Response(response.body, response);
  for (const [name, value] of Object.entries(cors)) out.headers.set(name, value);
  return out;
}

export default {
  fetch: (request: Request, env: Env) => respond(request, env),

  /** Runs every minute (see wrangler.toml). */
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    const now = Date.now();
    ctx.waitUntil(
      (async () => {
        const summary = await fireDue(env.DB, now, (endpoint) => sendPush(endpoint, vapidOf(env), now));
        if (summary.fired > 0) console.log("fired reminders", JSON.stringify(summary));
        await purgeOldNotifications(env.DB, now);
      })(),
    );
  },
};
