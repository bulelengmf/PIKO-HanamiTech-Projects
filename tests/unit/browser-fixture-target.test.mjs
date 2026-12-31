import { test } from "node:test";
import assert from "node:assert/strict";
import { browserTestOrigin, requireBrowserFixtureTarget } from "../../scripts/cloud-target.mjs";
const PROJECT_REF = "exampleprojref123456";

const env = {
  NEXT_PUBLIC_SUPABASE_URL: `https://${PROJECT_REF}.supabase.co`,
  SUPABASE_PROJECT_REF: PROJECT_REF,
  DATABASE_URL: `postgresql://postgres:synthetic@db.${PROJECT_REF}.supabase.co/postgres`,
  APP_BASE_URL: "http://127.0.0.1:3000",
  PIKO_ALLOW_DEV_WRITE: PROJECT_REF,
  PIKO_DEV_PASSWORD: "synthetic-test-password",
  PIKO_BROWSER_FIXTURES: PROJECT_REF,
  PIKO_DISPOSABLE_TEST_TARGET: 'verified',
};
test("authenticated browser fixtures require separate explicit opt-in", () => {
  assert.throws(() => requireBrowserFixtureTarget({ ...env, PIKO_DISPOSABLE_TEST_TARGET: undefined }));
  assert.throws(() => requireBrowserFixtureTarget({ ...env, PIKO_BROWSER_FIXTURES: undefined }));
  assert.throws(() => requireBrowserFixtureTarget({ ...env, PIKO_ALLOW_DEV_WRITE: undefined }));
});
test("browser fixture opt-in cannot override an unproven database or application target", () => {
  assert.throws(() => requireBrowserFixtureTarget({ ...env, SUPABASE_PROJECT_REF: "production" }));
  assert.throws(() => requireBrowserFixtureTarget({ ...env, APP_BASE_URL: "https://example.com" }));
  assert.throws(() => requireBrowserFixtureTarget({ ...env, PIKO_DEV_PASSWORD: "" }));
});
test("verified local browser fixture target retains TLS certificate verification", () => {
  assert.equal(requireBrowserFixtureTarget(env).ssl.rejectUnauthorized, true);
});
test("browser tests can use another local port without weakening origin validation", () => {
  assert.equal(browserTestOrigin({ APP_BASE_URL: "http://127.0.0.1:3001" }), "http://127.0.0.1:3001");
  assert.equal(requireBrowserFixtureTarget({ ...env, APP_BASE_URL: "http://127.0.0.1:3001" }).ssl.rejectUnauthorized, true);
  for (const address of ["https://example.com", "http://evil@127.0.0.1:3001", "http://127.0.0.1:3001/path"]) {
    assert.throws(() => browserTestOrigin({ APP_BASE_URL: address }));
  }
});
