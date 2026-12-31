import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  validateEmployee, validatePassword, requireUsersTarget, authClient, provisionEmployee, verifyEmployee,
} from "../../scripts/users-provision.mjs";

const PROJECT_REF = "exampleprojref123456";

const employee = { name: "Ni Made Sari", email: "sari@example.test", role: "barista" };
const password = "synthetic-long-password-123";
const actor = randomUUID();
const env = {
  NEXT_PUBLIC_SUPABASE_URL: `https://${PROJECT_REF}.supabase.co`,
  SUPABASE_PROJECT_REF: PROJECT_REF,
  DATABASE_URL: `postgres://postgres:synthetic@db.${PROJECT_REF}.supabase.co/postgres`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
  SUPABASE_SECRET_KEY: "sb_" + "secret_synthetic",
  PIKO_ALLOW_DEV_WRITE: PROJECT_REF,
};
const args = ["--environment", "development", "--project-ref", PROJECT_REF];

test("employee inputs normalize email and whitespace without changing aliases", () => {
  assert.deepEqual(validateEmployee({ name: "  Ni Made Sari  ", email: " SARI+Shift@EXAMPLE.TEST ", role: "purchaser" }),
    { name: "Ni Made Sari", email: "sari+shift@example.test", role: "purchaser" });
});
for (const change of [
  { name: "" }, { name: "x\nforged log" }, { name: "x".repeat(161) },
  { email: "no-at" }, { email: "a@b" }, { email: "a b@example.test" },
  { email: "a\n@example.test" }, { email: ".a@example.test" },
  { email: "a..b@example.test" }, { role: "admin" }, { role: "Purchasing" },
]) test("reject invalid input " + Object.keys(change)[0] + " " + JSON.stringify(change), () =>
  assert.throws(() => validateEmployee({ ...employee, ...change })));

test("password confirmation is required without trimming password", () => {
  assert.equal(validatePassword(password, password), password);
  for (const pair of [["short", "short"], [password, "different"], ["x".repeat(73), "x".repeat(73)], ["é".repeat(37), "é".repeat(37)], [password + "\n", password + "\n"]])
    assert.throws(() => validatePassword(...pair));
});

test("operator logout revokes only the CLI session", async () => {
  let requested;
  const client = authClient(env, async (url, init) => {
    requested = { url, init }; return new Response(null, { status: 204 });
  });
  await client.logout("synthetic-session");
  assert.equal(new URL(requested.url).searchParams.get("scope"), "local");
});

test("only explicit development target is accepted", () => {
  assert.equal(requireUsersTarget(env, args).verifyOnly, false);
  assert.equal(requireUsersTarget({ ...env, PIKO_ALLOW_DEV_WRITE: "" }, [...args, "--verify"]).verifyOnly, true);
  for (const invalid of [[], ["--environment", "production", "--project-ref", PROJECT_REF], [...args, "--password", password], [...args, "--verify", "--verify"]])
    assert.throws(() => requireUsersTarget(env, invalid));
  for (const change of [{ SUPABASE_PROJECT_REF: "production" }, { PIKO_ALLOW_DEV_WRITE: "" }, { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_SECRET_KEY }])
    assert.throws(() => requireUsersTarget({ ...env, ...change }, args));
  assert.throws(() => requireUsersTarget({ ...env,
    DATABASE_URL: `postgres://postgres.${PROJECT_REF}:synthetic@aws-0.pooler.supabase.com:6543/postgres`,
  }, args));
  assert.equal(requireUsersTarget({ ...env,
    DATABASE_URL: `postgres://postgres.${PROJECT_REF}:synthetic@aws-0.pooler.supabase.com:5432/postgres`,
  }, args).params.port, 5432);
});

test("Auth errors never contain upstream secrets and redirects are not followed", async () => {
  const client = authClient(env, async (_url, init) => {
    assert.equal(init.redirect, "error");
    return new Response(JSON.stringify({ message: password + env.SUPABASE_SECRET_KEY }), { status: 422 });
  });
  await assert.rejects(client.create(employee.email, password, randomUUID()), (error) => {
    assert.equal(error.message, "AUTH_REQUEST_FAILED");
    return true;
  });
});

// Only external DB/Auth effects are replaced. Production orchestration and validation run unchanged.
function fixture() {
  const state = { attempt: null, audits: [], profile: null, identities: [], creates: 0,
    operator: { user_id: actor, role: "management", is_active: true, provisioning_state: "ready" } };
  let snapshot;
  const db = { async query(sql, values = []) {
    const rows = (rows) => ({ rows, rowCount: rows.length });
    if (sql === "begin") { snapshot = structuredClone(state); return rows([]); }
    if (sql === "commit") {
      if (state.failCommit) { state.failCommit = false; snapshot = null; throw Error("lost commit response"); }
      snapshot = null; return rows([]);
    }
    if (sql === "rollback") {
      if (snapshot) { const { identities, creates, failProfile, operator } = state; Object.assign(state, snapshot, { identities, creates, failProfile, operator }); }
      snapshot = null; return rows([]);
    }
    if (sql.includes("pg_advisory")) return rows([{ locked: true }]);
    if (sql.includes("from piko_private.app_users where user_id=$1"))
      return rows(values[0] === actor ? (state.operator ? [state.operator] : []) : (state.profile ? [state.profile] : []));
    if (sql.includes("from piko_private.provisioning_attempts")) return rows(state.attempt ? [state.attempt] : []);
    if (sql.includes("from piko_private.audit_events"))
      return rows(state.audits.filter(a => a.entity_id === values[0] && a.action === values[1]));
    if (sql.includes("from auth.users")) return rows(state.identities.filter(u => u.email.toLowerCase() === values[0] || u.raw_app_meta_data.piko_attempt === values[1]));
    if (sql.startsWith("insert into piko_private.provisioning_attempts")) {
      state.attempt = { id: values[0], email: values[1], role: values[2], auth_user_id: null, state: "pending" }; return rows([]);
    }
    if (sql.startsWith("insert into piko_private.audit_events")) {
      state.audits.push({ actor_id: values[0], action: values[1], entity_id: values[2], metadata: JSON.parse(values[3]) }); return rows([]);
    }
    if (sql.startsWith("update piko_private.provisioning_attempts")) {
      if (sql.includes("auth_user_id=$2")) state.attempt.auth_user_id = values[1];
      if (sql.includes("state=$2")) state.attempt.state = values[1];
      return rows([]);
    }
    if (sql.startsWith("insert into piko_private.app_users")) {
      if (state.failProfile) { state.failProfile = false; throw Error("synthetic DB failure"); }
      assert.equal(state.profile, null, "existing profiles must never be overwritten");
      state.profile = { user_id: values[0], role: values[1], display_name: values[2], is_active: true, provisioning_state: "ready" };
      return rows([]);
    }
    throw Error("Unexpected SQL: " + sql);
  } };
  const auth = {
    async identity() { if (state.failAuth) throw Error("expired token"); return { id: actor }; },
    async create(email, _password, attemptId) {
      state.creates++;
      if (!state.failBeforeAuth) state.identities.push({ id: randomUUID(), email, raw_app_meta_data: { piko_attempt: attemptId } });
      if (state.timeout || state.failBeforeAuth) throw Error("response lost");
      return this.get(state.identities.at(-1).id);
    },
    async get(id) {
      const u = state.identities.find(u => u.id === id);
      if (!u) throw Error("not found");
      return { id: u.id, email: u.email, app_metadata: u.raw_app_meta_data };
    },
  };
  return { state, db, auth, run: (input = employee) => provisionEmployee({ db, auth, token: "synthetic-token", input, password }) };
}

test("successful creation is atomic, audited by the operator and idempotent", async () => {
  const f = fixture();
  const first = await f.run();
  assert.equal(first.role, "barista");
  assert.equal(f.state.profile.user_id, f.state.identities[0].id);
  assert.equal(f.state.attempt.state, "ready");
  const replay = await f.run();
  assert.equal(replay.userId, first.userId);
  assert.equal(f.state.creates, 1);
  assert.equal(f.state.audits.filter(a => a.action === "USER_PROVISIONED").length, 1);
  assert.equal(f.state.audits.find(a => a.action === "USER_PROVISIONED").actor_id, actor);
  assert.equal(JSON.stringify(f.state.audits).includes(password), false);
});

for (const change of [{ role: "barista" }, { role: "purchaser" }, { is_active: false }, { provisioning_state: "pending" }, { provisioning_state: "review-required" }])
  test("unauthorized operator cannot reserve or create: " + JSON.stringify(change), async () => {
    const f = fixture(); Object.assign(f.state.operator, change);
    await assert.rejects(f.run(), /FORBIDDEN/);
    assert.equal(f.state.attempt, null); assert.equal(f.state.creates, 0);
  });

test("expired Auth token is rejected even if DB profile is Management", async () => {
  const f = fixture(); f.state.failAuth = true;
  await assert.rejects(f.run()); assert.equal(f.state.creates, 0);
});

test("changed retry payload and existing identity cannot be adopted", async () => {
  const f = fixture(); await f.run();
  await assert.rejects(f.run({ ...employee, role: "management" }), /CONFLICT/);
  await assert.rejects(f.run({ ...employee, name: "Different Name" }), /CONFLICT/);
  assert.equal(f.state.profile.role, "barista");
  const other = fixture();
  other.state.identities.push({ id: randomUUID(), email: employee.email, raw_app_meta_data: {} });
  await assert.rejects(other.run(), /CONFLICT/); assert.equal(other.state.creates, 0);
});

test("Auth timeout with a committed identity is reconciled by attempt UUID", async () => {
  const f = fixture(); f.state.timeout = true;
  await assert.rejects(f.run());
  assert.equal(f.state.profile, null);
  f.state.timeout = false;
  const result = await f.run();
  assert.equal(result.userId, f.state.identities[0].id);
  assert.equal(f.state.creates, 1);
});

test("uncertain Auth failure without identity never blindly retries create", async () => {
  const f = fixture(); f.state.failBeforeAuth = true;
  await assert.rejects(f.run());
  f.state.failBeforeAuth = false;
  await assert.rejects(f.run(), /REVIEW_REQUIRED/);
  assert.equal(f.state.creates, 1);
});

test("DB failure leaves Auth recoverable but no active profile or success audit", async () => {
  const f = fixture(); f.state.failProfile = true;
  await assert.rejects(f.run());
  assert.equal(f.state.profile, null);
  assert.equal(f.state.audits.some(a => a.action === "USER_PROVISIONED"), false);
  await f.run(); assert.equal(f.state.creates, 1);
});

test("wrong Auth attempt metadata blocks recovery", async () => {
  const f = fixture(); f.state.timeout = true;
  await assert.rejects(f.run());
  f.state.identities[0].raw_app_meta_data.piko_attempt = randomUUID();
  await assert.rejects(f.run(), /CONFLICT/);
  assert.equal(f.state.profile, null); assert.equal(f.state.creates, 1);
});

test("read-only verification checks Auth, profile and audit without creating or updating", async () => {
  const f = fixture(); const created = await f.run();
  const before = structuredClone(f.state);
  const verified = await verifyEmployee({ db: f.db, auth: f.auth, token: "synthetic-token", email: employee.email });
  assert.deepEqual(verified, created); assert.deepEqual(f.state, before);
  f.state.profile.is_active = false;
  await assert.rejects(verifyEmployee({ db: f.db, auth: f.auth, token: "synthetic-token", email: employee.email }), /CONFLICT/);
});

test("operator revoked during Auth creation cannot activate a profile", async () => {
  const f = fixture(); const create = f.auth.create.bind(f.auth);
  f.auth.create = async (...args) => { const user = await create(...args); f.state.operator.is_active = false; return user; };
  await assert.rejects(f.run(), /FORBIDDEN/);
  assert.equal(f.state.profile, null); assert.equal(f.state.attempt.state, "auth-requested");
});

test("lost final COMMIT response does not downgrade ready and retry returns original UUID", async () => {
  const f = fixture(); const query = f.db.query.bind(f.db);
  f.db.query = async (sql, values) => {
    if (sql === "commit" && f.state.profile && !f.state.lostOnce) { f.state.lostOnce = true; f.state.failCommit = true; }
    return query(sql, values);
  };
  await assert.rejects(f.run());
  assert.equal(f.state.attempt.state, "ready");
  const result = await f.run();
  assert.equal(result.userId, f.state.profile.user_id);
  assert.equal(f.state.creates, 1);
  assert.equal(f.state.audits.filter(a => a.action === "USER_PROVISIONED").length, 1);
});
