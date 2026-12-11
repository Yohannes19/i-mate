import { beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import type { Db } from "../src/env";
import { MAX_PUSH_CHANGES, MAX_RECORD_CHARS } from "../src/sync";
import { createTestDb, makeCall, makeEnv, NOW, signedInDevice } from "./helpers";

let db: Db;
let raw: DatabaseSync;
beforeEach(() => {
  ({ db, raw } = createTestDb());
});

const expense = (id: string, over: Record<string, unknown> = {}) => ({ id, amountCents: 350, category: "food", note: "", date: "2026-12-03", createdAt: 1, ...over });
const change = (id: string, updatedAt: number, over: Record<string, unknown> = {}) => ({ table: "expenses", id, updatedAt, deleted: false, data: expense(id), ...over });

async function setup() {
  const { env } = await makeEnv(db);
  const call = makeCall(env, raw);
  const a = (await signedInDevice(call, env, "a@example.test")).creds;
  const b = (await signedInDevice(call, env, "b@example.test")).creds;
  const push = async (creds: typeof a, changes: unknown[]) => (await call("POST", "/v1/sync/push", { changes }, creds)).json() as Promise<{ applied: number; cursor: number }>;
  const pull = async (creds: typeof a, since = 0) => (await call("GET", `/v1/sync/pull?since=${since}`, undefined, creds)).json() as Promise<{ changes: any[]; cursor: number; more: boolean }>;
  return { call, a, b, push, pull };
}

describe("who may sync", () => {
  it("needs a signed-in user", async () => {
    const { call } = await setup();
    await expect(call("POST", "/v1/sync/push", { changes: [change("e1", NOW)] })).rejects.toMatchObject({ status: 401 });
    await expect(call("GET", "/v1/sync/pull?since=0")).rejects.toMatchObject({ status: 401 });
  });

  it("never shows one account another account's records", async () => {
    const { a, b, push, pull } = await setup();
    await push(a, [change("e1", NOW, { data: expense("e1", { note: "A-ONLY" }) })]);
    expect((await pull(a)).changes).toHaveLength(1);
    expect((await pull(b)).changes).toEqual([]);
    await push(b, [change("e1", NOW + 5, { data: expense("e1", { note: "B-VERSION" }) })]); // the same id in another account is a different record
    expect((await pull(a)).changes[0].data.note).toBe("A-ONLY");
  });
});

describe("pushing and pulling", () => {
  it("returns what was pushed, in order, with a cursor to continue from", async () => {
    const { a, push, pull } = await setup();
    const { applied, cursor } = await push(a, [change("e1", NOW), change("e2", NOW + 1)]);
    expect(applied).toBe(2);
    const all = await pull(a);
    expect(all.changes.map((c) => c.id)).toEqual(["e1", "e2"]);
    expect(all.cursor).toBe(cursor);
    expect((await pull(a, cursor)).changes).toEqual([]);
    await push(a, [change("e3", NOW + 2)]);
    expect((await pull(a, cursor)).changes.map((c) => c.id)).toEqual(["e3"]);
  });

  it("a deletion comes back as a tombstone with no data", async () => {
    const { a, push, pull } = await setup();
    await push(a, [change("e1", NOW)]);
    await push(a, [{ table: "expenses", id: "e1", updatedAt: NOW + 10, deleted: true }]);
    const [only] = (await pull(a)).changes;
    expect(only).toMatchObject({ id: "e1", deleted: true, data: null });
  });

  it("pages large pulls", async () => {
    const { a, push, pull } = await setup();
    for (let i = 0; i < 3; i++) await push(a, Array.from({ length: 200 }, (_, j) => change(`e${i}-${j}`, NOW)));
    const first = await pull(a);
    expect(first.changes).toHaveLength(500);
    expect(first.more).toBe(true);
    const second = await pull(a, first.cursor);
    expect(second.changes).toHaveLength(100);
    expect(second.more).toBe(false);
  });
});

describe("conflicts: the later change wins", () => {
  it("ignores an older change that arrives late, and accepts a newer one", async () => {
    const { a, push, pull } = await setup();
    await push(a, [change("e1", NOW + 100, { data: expense("e1", { note: "newer" }) })]);
    const late = await push(a, [change("e1", NOW, { data: expense("e1", { note: "older" }) })]);
    expect(late.applied).toBe(0);
    expect((await pull(a)).changes[0].data.note).toBe("newer");
    expect((await push(a, [change("e1", NOW + 200, { data: expense("e1", { note: "newest" }) })])).applied).toBe(1);
    expect((await pull(a)).changes[0].data.note).toBe("newest");
  });

  it("a stale edit cannot resurrect a deleted record", async () => {
    const { a, push, pull } = await setup();
    await push(a, [{ table: "expenses", id: "e1", updatedAt: NOW + 100, deleted: true }]);
    await push(a, [change("e1", NOW)]);
    expect((await pull(a)).changes[0]).toMatchObject({ deleted: true });
  });

  it("the same change sent twice is harmless", async () => {
    const { a, push, pull } = await setup();
    await push(a, [change("e1", NOW)]);
    await push(a, [change("e1", NOW)]);
    expect((await pull(a)).changes).toHaveLength(1);
  });
});

describe("taking your data off the server", () => {
  it("DELETE removes this account's records and only this account's", async () => {
    const { call, a, b, push, pull } = await setup();
    await push(a, [change("e1", NOW), change("e2", NOW)]);
    await push(b, [change("e1", NOW)]);
    const res = await call("DELETE", "/v1/sync", undefined, a);
    expect(await res.json()).toEqual({ deleted: 2 });
    expect((await pull(a)).changes).toEqual([]);
    expect((await pull(b)).changes).toHaveLength(1);
    await expect(call("DELETE", "/v1/sync")).rejects.toMatchObject({ status: 401 });
  });
});

describe("what the server refuses", () => {
  const cases: [string, unknown, number][] = [
    ["no changes", { changes: [] }, 422],
    ["no body", {}, 422],
    ["too many changes", { changes: Array.from({ length: MAX_PUSH_CHANGES + 1 }, (_, i) => change(`e${i}`, NOW)) }, 422],
    ["an unknown kind of record", { changes: [change("e1", NOW, { table: "passwords" })] }, 422],
    ["a missing id", { changes: [change("", NOW)] }, 422],
    ["a huge id", { changes: [change("x".repeat(121), NOW)] }, 422],
    ["a time in the far future", { changes: [change("e1", NOW + 7 * 24 * 3600_000)] }, 422],
    ["a time of zero", { changes: [change("e1", 0)] }, 422],
    ["a non-object record", { changes: [change("e1", NOW, { data: "text" })] }, 422],
    ["a record that is an array", { changes: [change("e1", NOW, { data: [1] })] }, 422],
    ["an oversized record", { changes: [change("e1", NOW, { data: { blob: "x".repeat(MAX_RECORD_CHARS) } })] }, 422],
    ["a delete flag that isn't a boolean", { changes: [change("e1", NOW, { deleted: "yes" })] }, 422],
  ];
  it.each(cases)("%s", async (_name, body, status) => {
    const { call, a } = await setup();
    await expect(call("POST", "/v1/sync/push", body, a)).rejects.toMatchObject({ status });
    expect(raw.prepare("SELECT COUNT(*) AS n FROM sync_records").get()).toEqual({ n: 0 }); // a bad batch stores nothing
  });

  it("a batch with one bad change stores none of it", async () => {
    const { call, a } = await setup();
    await expect(call("POST", "/v1/sync/push", { changes: [change("ok", NOW), change("bad", NOW, { table: "nope" })] }, a)).rejects.toMatchObject({ status: 422 });
    expect(raw.prepare("SELECT COUNT(*) AS n FROM sync_records").get()).toEqual({ n: 0 });
  });

  it.each(["-1", "abc", "1.5"])("pull with since=%s", async (since) => {
    const { call, a } = await setup();
    await expect(call("GET", `/v1/sync/pull?since=${since}`, undefined, a)).rejects.toMatchObject({ status: 422 });
  });

  it("deleting the account removes its records", async () => {
    const { a, push } = await setup();
    await push(a, [change("e1", NOW)]);
    raw.exec('DELETE FROM "user" WHERE email = \'a@example.test\'');
    expect(raw.prepare("SELECT COUNT(*) AS n FROM sync_records").get()).toEqual({ n: 0 });
  });
});
