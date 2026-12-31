export class ClientError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

type CacheEntry = {
  data: unknown;
  updatedAt: number;
};

let refreshing: Promise<unknown> | null = null;
let currentUserId: string | null = null;
const responseCache = new Map<string, CacheEntry>();
const inFlightGets = new Map<string, Promise<unknown>>();

function cacheKey(path: string): string {
  if (path === "auth/me") return "__auth__:auth/me";
  return `${currentUserId ?? "anon"}:${path}`;
}

export function getCachedApi<T>(path: string): T | undefined {
  if (typeof window === "undefined") return undefined;
  return responseCache.get(cacheKey(path))?.data as T | undefined;
}

export function clearApiCache(): void {
  responseCache.clear();
  inFlightGets.clear();
  currentUserId = null;
}

export function invalidateApiCache(pathPrefix?: string): void {
  if (!pathPrefix) {
    for (const key of responseCache.keys()) {
      if (key !== "__auth__:auth/me") responseCache.delete(key);
    }
    return;
  }
  const scopedPrefix = `${currentUserId ?? "anon"}:${pathPrefix}`;
  for (const key of responseCache.keys()) {
    if (key.startsWith(scopedPrefix)) responseCache.delete(key);
  }
}

async function performRequest<T>(
  path: string,
  method = "GET",
  body?: unknown,
  key?: string,
  retry = true,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/v1/" + path, {
      method,
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
    });
  } catch {
    throw new ClientError(
      "STATUS_UNKNOWN",
      503,
      "Koneksi belum terkonfirmasi. Periksa status operasi.",
    );
  }
  if (
    response.status === 401 &&
    retry &&
    !["auth/login", "auth/refresh", "auth/logout"].includes(path)
  ) {
    if (!refreshing)
      refreshing = api("auth/refresh", "POST", {}, undefined, false).finally(
        () => {
          refreshing = null;
        },
      );
    await refreshing;
    return performRequest(path, method, body, key, false);
  }
  if (response.status >= 500)
    throw new ClientError(
      "STATUS_UNKNOWN",
      503,
      method === "GET"
        ? "Koneksi belum terkonfirmasi. Muat ulang data."
        : path.startsWith("auth/")
          ? "Layanan belum tersedia. Coba lagi atau hubungi Management."
          : "Hasil penyimpanan belum diketahui. Periksa status operasi.",
    );
  let data;
  try {
    data = await response.json();
  } catch {
    throw new ClientError(
      "STATUS_UNKNOWN",
      503,
      "Respons belum terkonfirmasi. Periksa status operasi.",
    );
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      if (path === "auth/me") clearApiCache();
    }
    throw new ClientError(
      data.error?.code ?? "REQUEST_FAILED",
      response.status,
      data.error?.message ?? "Permintaan gagal.",
    );
  }
  if (!data || !Object.hasOwn(data, "data"))
    throw new ClientError(
      "STATUS_UNKNOWN",
      503,
      "Respons belum terkonfirmasi.",
    );

  const result = data.data as T;
  if (typeof window !== "undefined") {
    if (method === "GET") {
      if (
        path === "auth/me" &&
        result &&
        typeof result === "object" &&
        "user_id" in result &&
        typeof (result as { user_id?: unknown }).user_id === "string"
      ) {
        const nextUserId = (result as { user_id: string }).user_id;
        if (currentUserId && currentUserId !== nextUserId) {
          responseCache.clear();
        }
        currentUserId = nextUserId;
      }
      responseCache.set(cacheKey(path), { data: result, updatedAt: Date.now() });
    } else if (["auth/login", "auth/refresh", "auth/logout"].includes(path)) {
      clearApiCache();
    } else {
      invalidateApiCache();
    }
  }
  return result;
}

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  key?: string,
  retry = true,
): Promise<T> {
  if (path === "auth/logout" && method === "POST") {
    try {
      return await performRequest<T>(path, method, body, key, retry);
    } finally {
      clearApiCache();
    }
  }
  if (method !== "GET" || typeof window === "undefined") {
    return performRequest<T>(path, method, body, key, retry);
  }
  const k = cacheKey(path);
  const existing = inFlightGets.get(k);
  if (existing) return existing as Promise<T>;
  const req = performRequest<T>(path, method, body, key, retry).finally(() => {
    inFlightGets.delete(k);
  });
  inFlightGets.set(k, req);
  return req;
}

export async function swrApi<T>(
  path: string,
  onData: (data: T) => void,
): Promise<T> {
  const cached = getCachedApi<T>(path);
  if (cached !== undefined) {
    onData(cached);
    const fresh = await api<T>(path);
    onData(fresh);
    return fresh;
  }
  const fresh = await api<T>(path);
  onData(fresh);
  return fresh;
}
