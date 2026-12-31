import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operationKey } from '../../src/lib/operation-key.ts';

test('LAN HTTP without randomUUID still creates cryptographic RFC4122 version4 keys', () => {
  const original = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', {configurable:true,value:{getRandomValues: original.getRandomValues.bind(original)}});
  try {
    const keys = new Set(Array.from({length:100}, () => operationKey()));
    assert.equal(keys.size,100);
    for (const key of keys) assert.match(key,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  } finally { Object.defineProperty(globalThis,'crypto',{configurable:true,value:original}); }
});
