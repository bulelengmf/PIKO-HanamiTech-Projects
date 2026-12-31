export function resolveProjectRef(env = process.env) {
  const ref = env.SUPABASE_PROJECT_REF;
  if (typeof ref !== "string" || !/^[a-z0-9]{10,40}$/.test(ref)) {
    throw new Error("Konfigurasi SUPABASE_PROJECT_REF belum tersedia atau tidak sah.");
  }
  return ref;
}
export function browserTestOrigin(env) {
  const url = new URL(env.APP_BASE_URL || "http://127.0.0.1:3000");
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("Browser tests require a local HTTP application origin.");
  return url.origin;
}
export function requireBrowserFixtureTarget(env) {
  const projectRef = resolveProjectRef(env);
  const target = requireDisposableTestTarget(env);
  browserTestOrigin(env);
  if (
    env.PIKO_BROWSER_FIXTURES !== projectRef ||
    env.PIKO_ALLOW_DEV_WRITE !== projectRef ||
    !env.PIKO_DEV_PASSWORD ||
    !env.APP_BASE_URL
  )
    throw new Error("Browser fixtures require explicit opt-in after verified disposable development preflight.");
  return target;
}
export function requireDisposableTestTarget(env) {
  const projectRef = resolveProjectRef(env);
  if (env.PIKO_DISPOSABLE_TEST_TARGET !== 'verified' || env.PIKO_ALLOW_DEV_WRITE !== projectRef)
    throw new Error('Transactional tests require an isolated disposable target verified before explicit opt-in.');
  return validateTarget(env);
}
export function requireApprovedOperationalTestTarget(env) {
  const projectRef = resolveProjectRef(env);
  if (env.PIKO_OPERATIONAL_TEST_APPROVAL !== projectRef || env.PIKO_ALLOW_DEV_WRITE !== projectRef)
    throw new Error('Pengujian database operasional memerlukan opt-in eksplisit untuk project Piko. Target ini bukan disposable.');
  return validateTarget(env);
}
export function validateTarget(env) {
  const projectRef = resolveProjectRef(env);
  if (
    env.NEXT_PUBLIC_SUPABASE_URL !== `https://${projectRef}.supabase.co` ||
    env.SUPABASE_PROJECT_REF !== projectRef
  )
    throw new Error("Target Cloud tidak cocok.");
  if (!env.DATABASE_URL)
    throw new Error("Konfigurasi DATABASE_URL belum tersedia.");
  const u = new URL(env.DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(u.protocol))
    throw new Error("Protokol database tidak sah.");
  if (
    u.hostname !== `db.${projectRef}.supabase.co` &&
    !(
      u.hostname.endsWith(".pooler.supabase.com") &&
      decodeURIComponent(u.username) === `postgres.${projectRef}`
    )
  )
    throw new Error("Identitas koneksi tidak membuktikan target dev.");
  return {
    host: u.hostname,
    port: Number(u.port || 5432),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.slice(1) || "postgres",
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 15000,
  };
}
