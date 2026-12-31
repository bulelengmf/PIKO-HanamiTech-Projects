import assert from 'node:assert/strict';
import test from 'node:test';
import { TestScope } from '../helpers/scoped-acceptance.mjs';

const runPrefix = 'TEST_scope_20261121_';
const proof = { runPrefix, marker: `${runPrefix}item`, readConfirmed: true };

test('requires explicit registration for each record kind', () => {
  const scope = new TestScope(runPrefix);
  assert.throws(() => scope.require('item', 'new-item'), /unregistered/i);
  scope.register('item', 'new-item', proof);
  assert.equal(scope.require('item', 'new-item'), 'new-item');
  assert.throws(() => scope.require('item', 'old-item'), /unregistered/i);
  assert.throws(() => scope.require('category', 'new-item'), /unregistered/i);
});

test('registers only read-confirmed records with the exact TEST run prefix', () => {
  const scope = new TestScope(runPrefix);
  for (const invalid of [
    undefined,
    { ...proof, readConfirmed: false },
    { ...proof, runPrefix: 'TEST_foreign_' },
    { ...proof, marker: 'old-item' },
    { ...proof, marker: `other_${runPrefix}item` },
    { ...proof, marker: 'TEST_scope_20261121-other' },
  ]) {
    assert.throws(() => scope.register('item', 'old-item', invalid), /proof/i);
    assert.throws(() => scope.require('item', 'old-item'), /unregistered/i);
  }
});

test('rejects unsafe prefixes, empty IDs and unknown kinds', () => {
  for (const prefix of ['', 'production_', 'test_lower_', 'TEST_']) {
    assert.throws(() => new TestScope(prefix), /prefix/i);
  }
  const scope = new TestScope(runPrefix);
  for (const id of ['', null, undefined, 12, '   ']) {
    assert.throws(() => scope.register('item', id, proof), /id/i);
    assert.throws(() => scope.require('item', id), /id/i);
  }
  assert.throws(() => scope.register('__proto__', 'id', proof), /kind/i);
  assert.throws(() => scope.require('unknown', 'id'), /kind/i);
});

test('supports every explicitly scoped entity without exposing writable sets', () => {
  const scope = new TestScope(runPrefix);
  for (const kind of [
    'account', 'user', 'item', 'category', 'request', 'request_line',
    'purchase', 'purchase_line', 'receiving', 'count', 'movement', 'operation',
  ]) {
    scope.register(kind, `${kind}-id`, proof);
    assert.equal(scope.require(kind, `${kind}-id`), `${kind}-id`);
  }
  assert.equal(scope.ids, undefined);
});
