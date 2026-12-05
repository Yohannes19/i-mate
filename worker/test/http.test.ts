import { describe, expect, it } from "vitest";
import { HttpError, readJson } from "../src/http";

function post(body: string, headers: Record<string, string> = {}) {
  return new Request("https://example.test/", { method: "POST", body, headers });
}

describe("readJson", () => {
  it("parses a small body and treats an empty one as {}", async () => {
    expect(await readJson(post('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJson(post(""))).toEqual({});
  });

  it("refuses an oversized body", async () => {
    await expect(readJson(post("x".repeat(5000)))).rejects.toMatchObject({ status: 413 });
  });

  it("refuses on the declared size before reading the body", async () => {
    const request = post("{}", { "content-length": "999999" });
    let read = false;
    request.text = async () => ((read = true), "{}");
    await expect(readJson(request)).rejects.toBeInstanceOf(HttpError);
    expect(read).toBe(false);
  });

  it("rejects malformed JSON with 400", async () => {
    await expect(readJson(post("{nope"))).rejects.toMatchObject({ status: 400 });
  });
});
