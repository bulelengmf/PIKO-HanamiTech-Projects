export function requestBody(
  value: unknown,
  fields: string[],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !fields.includes(key))
  )
    throw new Error("Isian tidak sah atau memuat kolom yang tidak diizinkan.");
  return value as Record<string, unknown>;
}
export function passwordValue(value: unknown): string {
  if (typeof value !== "string" || !value.length || value.length > 512)
    throw new Error("Kata sandi wajib diisi.");
  return value;
}

export async function readBoundedJson(
  request: Request,
  maximum = 16384,
): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > maximum)
    throw new RangeError("Permintaan terlalu besar.");
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError("JSON wajib diisi.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        void reader.cancel().catch(() => {});
        throw new RangeError("Permintaan terlalu besar.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
