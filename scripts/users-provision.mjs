import { randomUUID } from "node:crypto";
import { resolveProjectRef, validateTarget } from "./cloud-target.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL = /[\p{Cc}\p{Cf}]/u;
const PURPOSE = "employee-cli-v1";

export function validateEmail(value) {
  if (typeof value !== "string" || CONTROL.test(value)) throw Error("INVALID_EMAIL");
  const email = value.trim().toLowerCase();
  const [local, domain, extra] = email.split("@");
  if (extra !== undefined || !local || !domain || email.length > 254 || local.length > 64 ||
      !/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local) || local.startsWith(".") ||
      local.endsWith(".") || local.includes("..") || !domain.includes(".") ||
      domain.split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
    throw Error("INVALID_EMAIL");
  return email;
}

export function validateEmployee({ name, email, role }) {
  if (typeof name !== "string" || CONTROL.test(name) || !name.trim() || name.trim().length > 160)
    throw Error("INVALID_NAME");
  if (!["barista", "purchaser", "management"].includes(role)) throw Error("INVALID_ROLE");
  return { name: name.trim(), email: validateEmail(email), role };
}

export function validatePassword(password, confirmation) {
  if (typeof password !== "string" || password.length < 16 || Buffer.byteLength(password, "utf8") > 72 ||
      CONTROL.test(password) || !password.trim() || password !== confirmation)
    throw Error("INVALID_PASSWORD");
  return password;
}

export function requireUsersTarget(env, args) {
  const projectRef = resolveProjectRef(env);
  const verifyOnly = args.includes("--verify");
  const expected = ["--environment", "development", "--project-ref", projectRef];
  const actual = args.filter(arg => arg !== "--verify");
  if (JSON.stringify(actual) !== JSON.stringify(expected) ||
      args.filter(arg => arg === "--verify").length > 1)
    throw Error("EXPLICIT_DEVELOPMENT_TARGET_REQUIRED");
  const params = validateTarget(env);
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "") ||
      !/^sb_secret_[A-Za-z0-9_-]+$/.test(env.SUPABASE_SECRET_KEY ?? "") ||
      params.database !== "postgres" || params.port !== 5432 ||
      (!verifyOnly && env.PIKO_ALLOW_DEV_WRITE !== projectRef))
    throw Error("INVALID_DEVELOPMENT_CONFIGURATION");
  return { params, verifyOnly };
}

export function authClient(env, fetcher = fetch) {
  const projectRef = resolveProjectRef(env);
  async function request(path, { token, admin = false, body, method = "GET" } = {}) {
    try {
      const response = await fetcher(`https://${projectRef}.supabase.co${path}`, {
        method, redirect: "error", cache: "no-store",
        headers: {
          apikey: admin ? env.SUPABASE_SECRET_KEY : env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error("AUTH_REQUEST_FAILED");
      if (response.status === 204) return null;
      return await response.json();
    } catch {
      // Never forward provider errors, which may include submitted credentials.
      throw Error("AUTH_REQUEST_FAILED");
    }
  }
  return {
    settings: () => request("/auth/v1/settings"),
    login: (email, password) => request("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } }),
    identity: token => request("/auth/v1/user", { token }),
    get: id => request(`/auth/v1/admin/users/${id}`, { admin: true }),
    create: (email, password, attemptId) => request("/auth/v1/admin/users", {
      method: "POST", admin: true,
      body: { email, password, email_confirm: true, app_metadata: { piko_attempt: attemptId } },
    }),
    logout: token => request("/auth/v1/logout?scope=local", { method: "POST", token }),
  };
}

export async function authorizeOperator(db, auth, token) {
  const user = await auth.identity(token);
  if (!UUID.test(user?.id ?? "")) throw Error("FORBIDDEN");
  const { rows } = await db.query(
    "select user_id,role,is_active,provisioning_state from piko_private.app_users where user_id=$1 for share", [user.id]);
  const profile = rows[0];
  if (rows.length !== 1 || profile.role !== "management" || profile.is_active !== true || profile.provisioning_state !== "ready")
    throw Error("FORBIDDEN");
  return user.id;
}

async function transaction(db, work) {
  await db.query("begin");
  try {
    const result = await work();
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback").catch(() => {});
    throw error;
  }
}

async function audit(db, actor, action, entity, metadata) {
  await db.query("insert into piko_private.audit_events(actor_id,action,entity_id,metadata) values($1,$2,$3,$4::jsonb)",
    [actor, action, entity, JSON.stringify(metadata)]);
}

async function findAttempt(db, input) {
  const { rows } = await db.query("select * from piko_private.provisioning_attempts where lower(trim(email))=$1", [input.email]);
  if (rows.length > 1) throw Error("IDENTITY_CONFLICT");
  const attempt = rows[0];
  if (!attempt) return null;
  const { rows: events } = await db.query("select actor_id,metadata from piko_private.audit_events where entity_id=$1 and action=$2", [attempt.id, "USER_PROVISIONING_STARTED"]);
  const metadata = events[0]?.metadata;
  if (events.length !== 1 || metadata?.purpose !== PURPOSE || metadata.name !== input.name ||
      metadata.email !== input.email || attempt.role !== input.role || metadata.role !== input.role ||
      !["pending", "auth-requested", "review-required", "ready"].includes(attempt.state))
    throw Error("ATTEMPT_CONFLICT");
  return attempt;
}

async function identities(db, input, attemptId) {
  return (await db.query(
    "select id,email,raw_app_meta_data from auth.users where lower(trim(email))=$1 or raw_app_meta_data->>'piko_attempt'=$2",
    [input.email, attemptId])).rows;
}

async function confirmedIdentity(db, auth, input, attempt) {
  const matches = await identities(db, input, attempt.id);
  if (!matches.length) {
    if (attempt.auth_user_id) throw Error("IDENTITY_CONFLICT");
    return null;
  }
  const row = matches[0];
  if (matches.length !== 1 || !UUID.test(row.id) || row.email?.toLowerCase() !== input.email ||
      row.raw_app_meta_data?.piko_attempt !== attempt.id ||
      (attempt.auth_user_id && attempt.auth_user_id !== row.id)) throw Error("IDENTITY_CONFLICT");
  const user = await auth.get(row.id);
  if (user?.id !== row.id || user.email?.toLowerCase() !== input.email || user.app_metadata?.piko_attempt !== attempt.id)
    throw Error("IDENTITY_CONFLICT");
  return user;
}

async function readyResult(db, input, attempt, user) {
  const { rows } = await db.query("select user_id,role,display_name,is_active,provisioning_state from piko_private.app_users where user_id=$1", [user.id]);
  const profile = rows[0];
  const { rows: events } = await db.query("select actor_id,metadata from piko_private.audit_events where entity_id=$1 and action=$2", [user.id, "USER_PROVISIONED"]);
  if (attempt.state !== "ready" || attempt.auth_user_id !== user.id || rows.length !== 1 ||
      profile.role !== input.role || profile.display_name !== input.name || profile.is_active !== true ||
      profile.provisioning_state !== "ready" || events.length !== 1 || events[0].metadata?.attemptId !== attempt.id)
    throw Error("PROFILE_CONFLICT");
  return { userId: user.id, attemptId: attempt.id, role: input.role, status: "ready" };
}

export async function provisionEmployee({ db, auth, token, input: rawInput, password }) {
  const input = validateEmployee(rawInput);
  validatePassword(password, password);
  let attempt;
  // Shared with cloud.mjs: CLI and synthetic provisioning cannot race each other.
  await db.query("select pg_advisory_lock(713524014)");
  try {
    attempt = await transaction(db, async () => {
      const actor = await authorizeOperator(db, auth, token);
      const existing = await findAttempt(db, input);
      if (existing) return existing;
      if ((await identities(db, input, null)).length) throw Error("IDENTITY_CONFLICT");
      const id = randomUUID();
      await db.query("insert into piko_private.provisioning_attempts(id,email,role) values($1,$2,$3)", [id, input.email, input.role]);
      await audit(db, actor, "USER_PROVISIONING_STARTED", id, { purpose: PURPOSE, ...input });
      return { id, email: input.email, role: input.role, auth_user_id: null, state: "pending" };
    });
    let user = await confirmedIdentity(db, auth, input, attempt);
    if (attempt.state === "ready") {
      if (!user) throw Error("IDENTITY_CONFLICT");
      return await readyResult(db, input, attempt, user);
    }
    if (!user) {
      if (attempt.state !== "pending") throw Error("REVIEW_REQUIRED");
      await transaction(db, async () => {
        await authorizeOperator(db, auth, token);
        await db.query("update piko_private.provisioning_attempts set state=$2 where id=$1", [attempt.id, "auth-requested"]);
      });
      await auth.create(input.email, password, attempt.id);
      user = await confirmedIdentity(db, auth, input, attempt);
      if (!user) throw Error("REVIEW_REQUIRED");
    }
    await transaction(db, async () => {
      await authorizeOperator(db, auth, token);
      await db.query("update piko_private.provisioning_attempts set auth_user_id=$2 where id=$1", [attempt.id, user.id]);
    });
    return await transaction(db, async () => {
      const actor = await authorizeOperator(db, auth, token);
      const existing = await db.query("select user_id,role,display_name,is_active,provisioning_state from piko_private.app_users where user_id=$1", [user.id]);
      if (existing.rowCount) throw Error("PROFILE_CONFLICT");
      await db.query("insert into piko_private.app_users(user_id,role,display_name,is_active,provisioning_state) values($1,$2,$3,true,'ready')", [user.id, input.role, input.name]);
      await db.query("update piko_private.provisioning_attempts set state=$2 where id=$1", [attempt.id, "ready"]);
      await audit(db, actor, "USER_PROVISIONED", user.id, { attemptId: attempt.id, purpose: PURPOSE, role: input.role });
      return { userId: user.id, attemptId: attempt.id, role: input.role, status: "ready" };
    });
  } catch (error) {
    if (attempt) {
      // A lost COMMIT response may already mean ready. Never downgrade a completed attempt.
      await transaction(db, async () => {
        const actor = await authorizeOperator(db, auth, token);
        const current = await findAttempt(db, input);
        if (current?.state === "ready") return;
        await db.query("update piko_private.provisioning_attempts set state=$2 where id=$1", [attempt.id, "review-required"]);
        await audit(db, actor, "USER_PROVISIONING_REVIEW_REQUIRED", attempt.id, { purpose: PURPOSE });
      }).catch(() => {});
    }
    throw error;
  } finally {
    await db.query("select pg_advisory_unlock(713524014)").catch(() => {});
  }
}

export async function verifyEmployee({ db, auth, token, email }) {
  const normalized = validateEmail(email);
  await authorizeOperator(db, auth, token);
  const { rows } = await db.query("select * from piko_private.provisioning_attempts where lower(trim(email))=$1", [normalized]);
  if (rows.length !== 1) throw Error("ATTEMPT_CONFLICT");
  const { rows: events } = await db.query("select actor_id,metadata from piko_private.audit_events where entity_id=$1 and action=$2", [rows[0].id, "USER_PROVISIONING_STARTED"]);
  const input = validateEmployee(events[0]?.metadata ?? {});
  if (input.email !== normalized) throw Error("IDENTITY_CONFLICT");
  const attempt = await findAttempt(db, input);
  const user = await confirmedIdentity(db, auth, input, attempt);
  if (!user) throw Error("IDENTITY_CONFLICT");
  return readyResult(db, input, attempt, user);
}
