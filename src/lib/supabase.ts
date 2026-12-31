import "server-only";
import { publicConfig } from "./supabase-config";
import { domainError } from "./domain-errors";
export function config() {
  try {
    return publicConfig(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    );
  } catch {
    throw new ApiError(
      503,
      "DEV_CONFIGURATION_REQUIRED",
      "Konfigurasi publishable development belum tersedia atau tidak sah.",
    );
  }
}
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function supabase(
  path: string,
  init: RequestInit = {},
  token?: string,
) {
  const { url, key } = config();
  let response: Response;
  try {
    response = await fetch(url + path, {
      ...init,
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        apikey: key,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ApiError(
      503,
      "STATUS_UNKNOWN",
      "Koneksi belum terkonfirmasi. Periksa status sebelum mencoba kembali.",
    );
  }
  if (response.status >= 500)
    throw new ApiError(
      503,
      "STATUS_UNKNOWN",
      "Hasil penyimpanan belum diketahui. Periksa status operasi.",
    );
  const body = await response.json().catch(() => null);
  if (response.ok && response.status !== 204 && body === null)
    throw new ApiError(
      503,
      "STATUS_UNKNOWN",
      "Respons belum terkonfirmasi. Periksa status operasi.",
    );
  if (!response.ok) {
    const code = typeof body?.message === "string" ? body.message : "";
    const known = domainError(code);
    if (known) throw new ApiError(known.status, known.code, known.message);
    if (response.status === 401)
      throw new ApiError(401, "UNAUTHENTICATED", "Silakan masuk kembali.");
    if (body?.code === "42501")
      throw new ApiError(403, "FORBIDDEN", "Akses tidak diizinkan.");
    if (
      body?.code === "23505" ||
      [
        "ALREADY_OPENED",
        "IDEMPOTENCY_CONFLICT",
        "UNIT_IMMUTABLE",
        "UNIT_CONFLICT",
        "SALE_COVERAGE_CONFLICT",
        "REVISION_CONFLICT",
        "LINE_ALREADY_DECIDED",
        "OVER_RECEIVING_APPROVAL_REQUIRED",
        "OVER_RECEIVING_REASON_REQUIRED",
        "REVISION_CONFLICT",
        "PURCHASE_LINE_ALREADY_ORDERED",
        "PURCHASE_REMAINDER_CLOSED",
        "UNNECESSARY_APPROVAL_REASON",
        "VALUATION_REVISION_CONFLICT",
        "STALE_COUNT",
        "COUNT_CHANGED",
        "COUNT_NOT_DRAFT",
        "COUNT_NOT_SUBMITTED",
        "COUNT_NOT_APPROVED",
      ].includes(code)
    )
      throw new ApiError(
        409,
        code || "CONFLICT",
        "Data sudah tercatat atau bertentangan. Periksa kembali.",
      );
    throw new ApiError(
      422,
      "INVALID_INPUT",
      "Data belum dapat diproses. Periksa isian atau hubungi Management.",
    );
  }
  return body;
}
export function rpc(
  name: string,
  payload: Record<string, unknown>,
  token: string,
) {
  return supabase(
    `/rest/v1/rpc/${name}`,
    { method: "POST", body: JSON.stringify(payload) },
    token,
  );
}
