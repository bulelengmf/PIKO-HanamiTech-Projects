import { test } from "node:test";
import assert from "node:assert/strict";
import { validateTarget, requireDisposableTestTarget, requireApprovedOperationalTestTarget } from "../../scripts/cloud-target.mjs";
const PROJECT_REF = "exampleprojref123456";
const env = {
  NEXT_PUBLIC_SUPABASE_URL: `https://${PROJECT_REF}.supabase.co`,
  SUPABASE_PROJECT_REF: PROJECT_REF,
  DATABASE_URL: `postgresql://postgres:synthetic@db.${PROJECT_REF}.supabase.co:5432/postgres`,
};
test('legacy development write permission alone cannot run transactional fixtures', () => {
  assert.throws(() => requireDisposableTestTarget({...env, PIKO_ALLOW_DEV_WRITE:PROJECT_REF}), /isolated|disposable/i);
  assert.throws(() => requireDisposableTestTarget({...env, PIKO_DISPOSABLE_TEST_TARGET:'verified'}));
  assert.equal(requireDisposableTestTarget({...env, PIKO_ALLOW_DEV_WRITE:PROJECT_REF, PIKO_DISPOSABLE_TEST_TARGET:'verified'}).ssl.rejectUnauthorized, true);
});
test("operational fixture requires explicit project opt-in without claiming disposable status", () => {
  assert.throws(() => requireApprovedOperationalTestTarget({...env, PIKO_ALLOW_DEV_WRITE:PROJECT_REF}), /opt-in eksplisit/i);
  const target=requireApprovedOperationalTestTarget({...env, PIKO_ALLOW_DEV_WRITE:PROJECT_REF, PIKO_OPERATIONAL_TEST_APPROVAL:PROJECT_REF});
  assert.equal(target.ssl.rejectUnauthorized, true);
});
test("direct dev connection requires TLS verification", () =>
  assert.equal(validateTarget(env).ssl.rejectUnauthorized, true));
test("pooler identity binds project ref", () =>
  assert.equal(
    validateTarget({
      ...env,
      DATABASE_URL: `postgresql://postgres.${PROJECT_REF}:synthetic@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`,
    }).user,
    `postgres.${PROJECT_REF}`,
  ));
for (const changes of [
  { SUPABASE_PROJECT_REF: "production" },
  { NEXT_PUBLIC_SUPABASE_URL: "https://production.supabase.co" },
  { DATABASE_URL: "postgres://postgres:synthetic@localhost/postgres" },
  {
    DATABASE_URL:
      "postgres://postgres:synthetic@aws-0.pooler.supabase.com/postgres",
  },
  { DATABASE_URL: "https://db.production.supabase.co" },
  { DATABASE_URL: "" },
])
  test(
    "reject unproven target " +
      Object.keys(changes)[0] +
      " " +
      JSON.stringify(changes),
    () => assert.throws(() => validateTarget({ ...env, ...changes })),
  );
