export type BaseUnit = "pcs" | "g" | "ml";
export type Role = "management" | "barista" | "purchaser";
export type Profile = {
  role: Role;
  is_active: boolean;
  provisioning_state: string;
};

export function quantity(raw: unknown, unit: BaseUnit): string {
  if (!["pcs", "g", "ml"].includes(unit) || typeof raw !== "string")
    throw new Error("Satuan atau angka tidak sah.");
  const text = raw.trim();
  if (!text) throw new Error("Jumlah wajib diisi.");
  if (text.startsWith("-")) throw new Error("Jumlah tidak boleh negatif.");
  if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(text))
    throw new Error("Format jumlah ambigu. Untuk seribu, ketik 1000 tanpa pemisah ribuan.");
  if (!/^\d+(?:[.,]\d{1,6})?$/.test(text))
    throw new Error(
      /\d[.,]\d{7,}/.test(text)
        ? "Jumlah maksimal enam angka desimal."
        : "Masukkan angka tanpa pemisah ribuan atau notasi ilmiah.",
    );
  const [whole, fraction = ""] = text.replace(",", ".").split(".");
  const normalizedWhole = whole.replace(/^0+(?=\d)/, "");
  if (normalizedWhole.length > 12) throw new Error("Angka melebihi batas.");
  if (unit === "pcs" && /[1-9]/.test(fraction))
    throw new Error("Gunakan bilangan bulat untuk pcs.");
  const tail = fraction.replace(/0+$/, "");
  return normalizedWhole + (tail ? `.${tail}` : "");
}

function scaled(value: string): bigint {
  const canonical = quantity(value, "g");
  const [whole, fraction = ""] = canonical.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
}
export function stockStatus(qty: string | null, minimum: string | null): string {
  if (qty === null) return "Belum dibuka";
  if (scaled(qty) === 0n) return "Habis";
  if (minimum === null) return "Stok cukup";
  return scaled(qty) <= scaled(minimum) ? "Menipis" : "Stok cukup";
}
export function roleAllowed(
  profile: Profile | null,
  managementOnly: boolean,
): boolean {
  return (
    !!profile &&
    profile.is_active &&
    profile.provisioning_state === "ready" &&
    ["management", "barista", "purchaser"].includes(profile.role) &&
    (!managementOnly || profile.role === "management")
  );
}
