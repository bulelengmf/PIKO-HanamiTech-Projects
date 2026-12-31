import { test } from "node:test";
import assert from "node:assert/strict";
import { publicConfig } from "../../src/lib/supabase-config.ts";
const PROJECT_REF = "exampleprojref123456";
const url = `https://${PROJECT_REF}.supabase.co`;
test("runtime only accepts dev publishable key, never admin or legacy service JWT", () => {
  assert.deepEqual(publicConfig(url, "sb_publishable_synthetic"), {
    url,
    key: "sb_publishable_synthetic",
  });
  assert.deepEqual(publicConfig(url, "sb_publishable_synthetic", PROJECT_REF), {
    url,
    key: "sb_publishable_synthetic",
  });
  for (const key of [
    "sb_" + "secret_synthetic",
    "eyJhbGciOiJIUzI1NiJ9.secret.signature",
    "",
    undefined,
  ])
    assert.throws(() => publicConfig(url, key, PROJECT_REF));
  assert.throws(() =>
    publicConfig("https://production.supabase.co", "sb_publishable_synthetic", PROJECT_REF),
  );
  assert.throws(() =>
    publicConfig("http://exampleprojref123456.supabase.co", "sb_publishable_synthetic"),
  );
});
