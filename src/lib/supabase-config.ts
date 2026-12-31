export function publicConfig(
  url: unknown,
  key: unknown,
  expectedRef: unknown = process.env.SUPABASE_PROJECT_REF,
): { url: string; key: string } {
  if (typeof url !== "string" || !url) {
    throw new Error(
      "Konfigurasi publishable development wajib; secret administratif ditolak.",
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(
      "Konfigurasi publishable development wajib; secret administratif ditolak.",
    );
  }
  const hasValidHost = /^[a-z0-9]{10,40}\.supabase\.co$/.test(parsed.hostname);
  const matchesExpectedRef =
    typeof expectedRef !== "string" ||
    expectedRef.length === 0 ||
    url === `https://${expectedRef}.supabase.co`;
  if (
    parsed.protocol !== "https:" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.port !== "" ||
    parsed.pathname !== "/" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    url !== parsed.origin ||
    !hasValidHost ||
    !matchesExpectedRef ||
    typeof key !== "string" ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
  )
    throw new Error(
      "Konfigurasi publishable development wajib; secret administratif ditolak.",
    );
  return { url, key };
}
