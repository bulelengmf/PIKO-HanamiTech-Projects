import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatCurrency, formatDecimal, formatUnitCost } from '../../src/lib/format-amount.ts';

test('display rounding keeps database precision separate from IDR totals and unit cost', () => {
  assert.equal(formatCurrency('218500.000000000001'), '218.500');
  assert.equal(formatCurrency('4200.999999999999'), '4.201');
  assert.equal(formatUnitCost('1000.125000000000000001'), '1.000,125');
  assert.equal(formatUnitCost('0.000000999999'), '0,000001');
  assert.equal(formatDecimal('1.500000'), '1,5');
  assert.equal(formatUnitCost(null), 'Data biaya belum lengkap');
});
