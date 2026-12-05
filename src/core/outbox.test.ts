import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as apiModule from "./api";
import { ApiError } from "./api";
import { createDatabase, type PersonalOSDB } from "./db";
import { enqueueDelete, enqueueUpsert, flushOutbox, pendingCount } from "./outbox";

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
  vi.restoreAllMocks();
});

const payload = (title: string) => ({ title, dueAt: 1_800_000_000_000, repeat: "none", anchorDay: null, timezone: "Europe/Berlin" });
const signIn = () => apiModule.saveSession("token-1", "device-1", "me@example.test", db);
const kinds = async () => (await db.outbox.orderBy("id").toArray()).map((i) => `${i.kind}:${i.entityId}`);

describe("queuing", () => {
  it("keeps only the latest change for each reminder", async () => {
    await enqueueUpsert("r1", payload("first"), db);
    await enqueueUpsert("r1", payload("second"), db);
    await enqueueUpsert("r2", payload("other"), db);
    expect(await kinds()).toEqual(["reminder.upsert:r1", "reminder.upsert:r2"]);
    expect(JSON.parse((await db.outbox.where("entityId").equals("r1").first())!.payload).title).toBe("second");
  });

  it("a delete replaces an earlier edit (no point creating then deleting on the server)", async () => {
    await enqueueUpsert("r1", payload("x"), db);
    await enqueueDelete("r1", db);
    expect(await kinds()).toEqual(["reminder.delete:r1"]);
  });
});

describe("sending", () => {
  it("does nothing, and keeps the queue, while the device is not paired", async () => {
    await enqueueUpsert("r1", payload("x"), db);
    const put = vi.spyOn(apiModule.api, "putReminder");
    expect(await flushOutbox(db)).toEqual({ status: "idle" });
    expect(put).not.toHaveBeenCalled();
    expect(await pendingCount(db)).toBe(1);
  });

  it("sends everything in order and empties the queue", async () => {
    await signIn();
    await enqueueUpsert("r1", payload("a"), db);
    await enqueueUpsert("r2", payload("b"), db);
    await enqueueDelete("r3", db);
    const calls: string[] = [];
    vi.spyOn(apiModule.api, "putReminder").mockImplementation(async (_t, id) => void calls.push(`put:${id}`));
    vi.spyOn(apiModule.api, "deleteReminder").mockImplementation(async (_t, id) => void calls.push(`del:${id}`));
    expect(await flushOutbox(db)).toEqual({ status: "done", sent: 3 });
    expect(calls).toEqual(["put:r1", "put:r2", "del:r3"]);
    expect(await pendingCount(db)).toBe(0);
  });

  it("when the network fails it stops, keeps the change, and counts the attempt", async () => {
    await signIn();
    await enqueueUpsert("r1", payload("a"), db);
    await enqueueUpsert("r2", payload("b"), db);
    vi.spyOn(apiModule.api, "putReminder").mockRejectedValue(new ApiError(0, "offline"));
    expect(await flushOutbox(db)).toEqual({ status: "retry", sent: 0 });
    expect(await pendingCount(db)).toBe(2); // nothing lost
    expect((await db.outbox.orderBy("id").first())!.attempts).toBe(1);
  });

  it("a server error is retried later too", async () => {
    await signIn();
    await enqueueUpsert("r1", payload("a"), db);
    vi.spyOn(apiModule.api, "putReminder").mockRejectedValue(new ApiError(503, "down"));
    expect((await flushOutbox(db)).status).toBe("retry");
    expect(await pendingCount(db)).toBe(1);
  });

  it("sends what it can and stops at the first failure, preserving order", async () => {
    await signIn();
    await enqueueUpsert("r1", payload("a"), db);
    await enqueueUpsert("r2", payload("b"), db);
    vi.spyOn(apiModule.api, "putReminder")
      .mockResolvedValueOnce(undefined as never)
      .mockRejectedValueOnce(new ApiError(0, "offline"));
    expect(await flushOutbox(db)).toEqual({ status: "retry", sent: 1 });
    expect(await kinds()).toEqual(["reminder.upsert:r2"]);
  });

  it("drops a change the server permanently refuses, so it can't block the rest", async () => {
    await signIn();
    await enqueueUpsert("bad", payload("a"), db);
    await enqueueUpsert("good", payload("b"), db);
    vi.spyOn(apiModule.api, "putReminder").mockImplementation(async (_t, id) => {
      if (id === "bad") throw new ApiError(422, "Give the reminder a title.");
    });
    expect(await flushOutbox(db)).toEqual({ status: "done", sent: 1 });
    expect(await pendingCount(db)).toBe(0);
  });

  it("forgets a token the server rejects (401) but keeps the queue until the person signs in again", async () => {
    await signIn();
    await enqueueUpsert("r1", payload("a"), db);
    vi.spyOn(apiModule.api, "putReminder").mockRejectedValue(new ApiError(401, "no"));
    expect(await flushOutbox(db)).toEqual({ status: "signed-out" });
    expect(await apiModule.getToken(db)).toBeNull();
    expect(await pendingCount(db)).toBe(1);
  });

  it("two flushes at once do not send anything twice", async () => {
    await signIn();
    await enqueueUpsert("r1", payload("a"), db);
    const put = vi.spyOn(apiModule.api, "putReminder").mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    await Promise.all([flushOutbox(db), flushOutbox(db), flushOutbox(db)]);
    expect(put).toHaveBeenCalledTimes(1);
  });
});
