export function formatDecimal(raw: string | null): string {
  if (raw === null) return "Data biaya belum lengkap";
  const [whole, fraction] = raw.split(".");
  const meaningful = fraction?.replace(/0+$/, "");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (meaningful ? "," + meaningful : "");
}

export function formatCurrency(raw: string | null): string {
  if (raw === null) return "Data biaya belum lengkap";
  const negative = raw.startsWith("-");
  const [whole, fraction = ""] = (negative ? raw.slice(1) : raw).split(".");
  const rounded = BigInt(whole) + (fraction[0] >= "5" ? 1n : 0n);
  return `${negative && rounded !== 0n ? "-" : ""}${formatDecimal(String(rounded))}`;
}

export function formatUnitCost(raw: string | null): string {
  if (raw === null) return "Data biaya belum lengkap";
  const [whole, fraction = ""] = raw.split(".");
  const scaled = BigInt(whole) * 1_000_000n + BigInt(fraction.slice(0, 6).padEnd(6, "0")) + (fraction[6] >= "5" ? 1n : 0n);
  return formatDecimal(`${scaled / 1_000_000n}.${String(scaled % 1_000_000n).padStart(6, "0")}`);
}
