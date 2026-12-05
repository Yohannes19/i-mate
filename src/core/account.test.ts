import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkCredentials, signIn, signOut, signUp } from "./account";
import * as apiModule from "./api";
import { ApiError, clearSession, getEmail, getSession } from "./api";

beforeEach(async () => {
  vi.restoreAllMocks();
  await clearSession();
});

const mocks = () => ({
  signUp: vi.spyOn(apiModule.api, "signUp").mockResolvedValue("tok-new"),
  signIn: vi.spyOn(apiModule.api, "signIn").mockResolvedValue("tok-in"),
  createDevice: vi.spyOn(apiModule.api, "createDevice").mockResolvedValue({ deviceId: "dev-1" }),
  deleteDevice: vi.spyOn(apiModule.api, "deleteDevice").mockResolvedValue(undefined as never),
  signOut: vi.spyOn(apiModule.api, "signOut").mockResolvedValue(undefined as never),
});

describe("checking what was typed, before asking the server", () => {
  it.each([
    ["a@example.test", "long enough password", null],
    ["  a@example.test  ", "long enough password", null],
    ["not-an-email", "long enough password", /valid email/],
    ["a@b", "long enough password", /valid email/],
    ["", "long enough password", /valid email/],
    ["a@example.test", "short", /at least 10/],
    ["a@example.test", "ninechars", /at least 10/],
  ])("%j with %j", (email, password, expected) => {
    const result = checkCredentials(email, password);
    if (expected === null) expect(result).toBeNull();
    else expect(result).toMatch(expected);
  });
});

describe("creating an account", () => {
  it("signs up, registers this device, and remembers the sign-in", async () => {
    const m = mocks();
    expect(await signUp("  Me@Example.TEST ", "long enough password", "the-code")).toEqual({ ok: true });
    expect(m.signUp).toHaveBeenCalledWith("me@example.test", "long enough password", "the-code"); // email tidied
    expect(m.createDevice).toHaveBeenCalledWith("tok-new");
    expect(await getSession()).toEqual({ token: "tok-new", deviceId: "dev-1" });
    expect(await getEmail()).toBe("me@example.test");
  });

  it("asks nothing of the server when the form is wrong", async () => {
    const m = mocks();
    expect(await signUp("nope", "long enough password", "code")).toMatchObject({ ok: false, message: expect.stringMatching(/valid email/) });
    expect(await signUp("a@example.test", "short", "code")).toMatchObject({ ok: false });
    expect(await signUp("a@example.test", "long enough password", "  ")).toMatchObject({ ok: false, message: "Enter the invite code." });
    expect(m.signUp).not.toHaveBeenCalled();
  });

  it("shows the server's reason and stores nothing when sign-up is refused", async () => {
    const m = mocks();
    m.signUp.mockRejectedValue(new ApiError(403, "That invite code isn't right."));
    expect(await signUp("a@example.test", "long enough password", "wrong")).toEqual({ ok: false, message: "That invite code isn't right.", status: 403 });
    expect(m.createDevice).not.toHaveBeenCalled();
    expect(await getSession()).toBeNull();
  });

  it("if the device can't be registered, the person is NOT left half signed in", async () => {
    const m = mocks();
    m.createDevice.mockRejectedValue(new ApiError(0, "Can't reach the server. Check your connection."));
    expect(await signUp("a@example.test", "long enough password", "code")).toMatchObject({ ok: false, status: 0 });
    expect(await getSession()).toBeNull();
    expect(await apiModule.getToken()).toBeNull();
  });
});

describe("signing in", () => {
  it("signs in, registers this device (each sign-in is a device), and remembers it", async () => {
    const m = mocks();
    expect(await signIn(" ME@example.test", "pw pw pw pw pw")).toEqual({ ok: true });
    expect(m.signIn).toHaveBeenCalledWith("me@example.test", "pw pw pw pw pw");
    expect(await getSession()).toEqual({ token: "tok-in", deviceId: "dev-1" });
  });

  it("needs both fields", async () => {
    const m = mocks();
    expect(await signIn("", "pw")).toMatchObject({ ok: false });
    expect(await signIn("a@example.test", "")).toMatchObject({ ok: false });
    expect(m.signIn).not.toHaveBeenCalled();
  });

  it("a wrong password says so and stores nothing", async () => {
    const m = mocks();
    m.signIn.mockRejectedValue(new ApiError(401, "That email or password isn't right."));
    expect(await signIn("a@example.test", "wrong")).toEqual({ ok: false, message: "That email or password isn't right.", status: 401 });
    expect(await getSession()).toBeNull();
  });
});

describe("signing out", () => {
  it("tells the server, then forgets the sign-in here", async () => {
    const m = mocks();
    await signUp("a@example.test", "long enough password", "code");
    await signOut();
    expect(m.deleteDevice).toHaveBeenCalledWith({ token: "tok-new", deviceId: "dev-1" });
    expect(m.signOut).toHaveBeenCalledWith("tok-new");
    expect(await getSession()).toBeNull();
    expect(await getEmail()).toBeNull();
  });

  it("works with no connection: the sign-in is forgotten here regardless", async () => {
    const m = mocks();
    await signUp("a@example.test", "long enough password", "code");
    m.deleteDevice.mockRejectedValue(new ApiError(0, "offline"));
    m.signOut.mockRejectedValue(new ApiError(0, "offline"));
    await expect(signOut()).resolves.toBeUndefined();
    expect(await getSession()).toBeNull();
  });

  it("is harmless when nobody is signed in", async () => {
    const m = mocks();
    await signOut();
    expect(m.deleteDevice).not.toHaveBeenCalled();
    expect(m.signOut).not.toHaveBeenCalled();
  });
});
