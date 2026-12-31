import { test } from 'node:test';
import assert from 'node:assert/strict';
import { domainError } from '../../src/lib/domain-errors.ts';

test('insufficient stock keeps a stable code and gives a useful Indonesian message', () => {
  assert.deepEqual(domainError('INSUFFICIENT_STOCK'), {
    status: 409,
    code: 'INSUFFICIENT_STOCK',
    message: 'Stok tidak cukup. Muat ulang saldo sebelum mengubah jumlah yang diminta.',
  });
});
test('unknown database messages are never passed through as user text', () => {
  assert.equal(domainError('sensitive database detail'), null);
});
