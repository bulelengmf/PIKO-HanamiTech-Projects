export function domainError(code: string) {
  if (code === "INSUFFICIENT_STOCK")
    return {
      status: 409,
      code,
      message: "Stok tidak cukup. Muat ulang saldo sebelum mengubah jumlah yang diminta.",
    };
  return null;
}