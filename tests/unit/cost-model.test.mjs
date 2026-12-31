import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costIdr, openingValue } from '../../src/features/inventory/cost-model.ts';

test('reference and actual costs are independent decimal inputs', () => {
  assert.equal(costIdr('0017000.000000000001'), '17000.000000000001');
  assert.equal(costIdr(null), null);
  assert.equal(openingValue('2', 'pcs', '11.4'), '22.8');
  assert.equal(openingValue('0', 'pcs', '168000'), '0');
  assert.equal(openingValue('1', 'pcs', null), null);
  assert.equal(openingValue('0.000001', 'g', '0.000000000001'), '0.000000000000000001');
});

test('cost rejects float, negative, excess precision and invalid quantity', () => {
  for (const value of [-1, '-1', '1e3', '1.0000000000001', '10000000000000000']) {
    assert.throws(() => costIdr(value));
  }
  assert.throws(() => openingValue('1.5', 'pcs', '17'));
});
