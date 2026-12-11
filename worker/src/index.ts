import { adminStats, requireAdmin } from "./admin";
import { chat, MAX_BODY_CHARS, type AiClient, geminiClient } from "./ai";
import { authFor, checkInvite, createDevice, deleteDevice, getCaller, requireDevice, type Auth } from "./auth";
import type { Env, ExecutionContext, ScheduledController } from "./env";
import { corsHeaders, HttpError, json, readJson } from "./http";
import { deleteAll, MAX_SYNC_BODY_CHARS, parseSince, pullChanges, pushChanges, validateChanges } from "./sync";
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
  deps: { makeAiClient?: (apiKey: string) => AiClient; authDatabase?: unknown; auth?: Auth } = {},
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const db = env.DB;

  if (method === "OPTIONS") return new Response(null, { status: 204 });

  // Public: the phone needs the public key to subscribe.
  if (method === "GET" && path === "/v1/config") return json({ vapidPublicKey: env.VAPID_PUBLIC_KEY });

  // Accounts: sign up, sign in, sign out and so on are Better Auth's. Creating one needs the invite code.
  const auth = deps.auth ?? authFor((deps.authDatabase ?? env.DB) as never, env);
  if (path.startsWith("/api/auth/")) {
    if (method === "POST" && path === "/api/auth/sign-up/email") await checkInvite(env, request);
    return auth.handler(request);
  }

  // Everything below needs a signed-in user.
  const caller = await getCaller(auth, request);

  // The owner's numbers (accounts and AI use). Anyone else gets a plain 404.
  if (method === "GET" && path === "/v1/admin/stats") {
    requireAdmin(env, caller.email);
    return json(await adminStats(env, db, now));
  }

  // Register this phone or browser as one of the user's devices.
  if (method === "POST" && path === "/v1/devices") return json(await createDevice(db, caller.userId, now), 201);

  // "Ask the Brain" belongs to the person, not to a device. One call = one model turn
  // (an answer, or a request to run a tool on the phone); see ai.ts.
  if (method === "POST" && path === "/v1/ai/chat") {
    const body = await readJson(request, MAX_BODY_CHARS);
    return json(await chat(env, db, caller.userId, body, now, deps.makeAiClient ?? geminiClient));
  }

  // Sync: the person's records, per account (not per device). See sync.ts.
  if (method === "POST" && path === "/v1/sync/push") {
    const changes = validateChanges(await readJson(request, MAX_SYNC_BODY_CHARS), now);
    return json(await pushChanges(db, caller.userId, changes));
  }
  if (method === "DELETE" && path === "/v1/sync") return json({ deleted: await deleteAll(db, caller.userId) });
  if (method === "GET" && path === "/v1/sync/pull") {
    return json(await pullChanges(db, caller.userId, parseSince(url.searchParams.get("since"))));
  }

  // Everything below is about one particular device of this user.
  const device = await requireDevice(db, caller.userId, request, now);

  if (method === "DELETE" && path === "/v1/device") {
    await deleteDevice(db, caller.userId, device.id);
    return json({ ok: true });
  }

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
