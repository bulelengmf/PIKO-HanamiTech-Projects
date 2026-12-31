import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCountLine, validateCountRevision } from '../../src/features/operations/stock-count-domain.ts';

test('count mutation requires an explicit safe positive revision', () => {
  for (const raw of [undefined,null,true,0,-1,1.1,'','01','1e1',9007199254740992,'9007199254740992']) assert.throws(() => validateCountRevision(raw));
  for (const raw of [1,'1',9007199254740991,'9007199254740991']) assert.equal(validateCountRevision(raw), Number(raw));
});

test('count variance uses decimal strings and the item\'s base unit',()=>{
  assert.deepEqual(validateCountLine({system_qty:'12.5',physical_qty:'11.25',unit:'g'}),{variance:'-1.25'});
  assert.deepEqual(validateCountLine({system_qty:'0',physical_qty:'2',unit:'pcs'}),{variance:'2'});
  assert.throws(()=>validateCountLine({system_qty:'1.5',physical_qty:'1',unit:'pcs'}),/integer/);
  assert.throws(()=>validateCountLine({system_qty:'1',physical_qty:'-1',unit:'ml'}),/non-negative/);
});
