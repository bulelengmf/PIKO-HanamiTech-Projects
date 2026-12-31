import { test } from "node:test";
import assert from "node:assert/strict";
import {
  requestBody,
  passwordValue,
} from "../../src/lib/request-validation.ts";
test("reject unknown cost and role fields at boundary", () => {
  assert.throws(() =>
    requestBody({ item_id: "x", quantity: "1", unit_cost: "0" }, [
      "item_id",
      "quantity",
    ]),
  );
  assert.throws(() =>
    requestBody({ email: "x", password: "y", role: "management" }, [
      "email",
      "password",
    ]),
  );
});
test("password whitespace is significant", () =>
  assert.equal(passwordValue("  abc  "), "  abc  "));
test("reject invalid bodies", () => {
  for (const value of [null, [], 3, "x"])
    assert.throws(() => requestBody(value, []));
});

test("body size is bounded while reading, including missing content-length", async () => {
  const { readBoundedJson } =
    await import("../../src/lib/request-validation.ts");
  assert.deepEqual(
    await readBoundedJson(
      new Request("https://piko.test", { method: "POST", body: '{"ok":true}' }),
    ),
    { ok: true },
  );
  await assert.rejects(
    readBoundedJson(
      new Request("https://piko.test", {
        method: "POST",
        body: "x".repeat(16385),
      }),
    ),
    RangeError,
  );
  await assert.rejects(
    readBoundedJson(
      new Request("https://piko.test", {
        method: "POST",
        headers: { "Content-Length": "16385" },
        body: "{}",
      }),
    ),
    RangeError,
  );
  await assert.rejects(
    readBoundedJson(
      new Request("https://piko.test", { method: "POST", body: "bad json" }),
    ),
    SyntaxError,
  );
});
