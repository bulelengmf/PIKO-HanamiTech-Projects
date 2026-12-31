import { quantity, type BaseUnit } from './domain.ts';

export function costIdr(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string' || !/^\d+(?:\.\d{1,12})?$/.test(raw))
    throw new Error('Biaya IDR harus berupa angka desimal tanpa pemisah ribuan.');
  const [whole, fraction = ''] = raw.split('.');
  const normalized = whole.replace(/^0+(?=\d)/, '');
  if (normalized.length > 16) throw new Error('Biaya IDR melebihi batas presisi.');
  const tail = fraction.replace(/0+$/, '');
  return normalized + (tail ? '.' + tail : '');
}

export function openingValue(rawQuantity: string, unit: BaseUnit, rawCost: string | null): string | null {
  const q = quantity(rawQuantity, unit);
  const cost = costIdr(rawCost);
  if (cost === null) return null;
  const scaled = (value: string, digits: number) => {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * 10n ** BigInt(digits) + BigInt(fraction.padEnd(digits, '0') || '0');
  };
  const result = scaled(q, 6) * scaled(cost, 12);
  const whole = result / 10n ** 18n;
  const fraction = (result % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return whole.toString() + (fraction ? '.' + fraction : '');
}
