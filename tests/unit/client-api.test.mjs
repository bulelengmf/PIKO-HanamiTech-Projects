import { test } from "node:test";
import assert from "node:assert/strict";
import { api, ClientError } from "../../src/lib/client-api.ts";
const originalFetch = globalThis.fetch;
test("retry after refresh preserves operation key and payload", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push([url, init]);
    if (calls.length === 1)
      return Response.json({ error: {} }, { status: 401 });
    return Response.json({ data: { ready: true } });
  };
  try {
    await api(
      "inventory/opening-balances",
      "POST",
      { quantity: "1" },
      "same-key",
    );
    assert.equal(calls.length, 3);
    assert.equal(
      calls[0][1].headers["Idempotency-Key"],
      calls[2][1].headers["Idempotency-Key"],
    );
    assert.equal(calls[0][1].body, calls[2][1].body);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
test("network and unreadable responses remain unknown", async () => {
  try {
    for (const fetcher of [
      async () => {
        throw Error("offline");
      },
      async () => new Response("bad gateway", { status: 502 }),
      async () => new Response("not json"),
    ]) {
      globalThis.fetch = fetcher;
      await assert.rejects(
        api("inventory/opening-balances", "POST", {}, "key"),
        (e) => e instanceof ClientError && e.code === "STATUS_UNKNOWN",
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
