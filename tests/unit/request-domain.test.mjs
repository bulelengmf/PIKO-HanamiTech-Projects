import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRequest, validateDecision, validateRequestLineEdit, validateRequestLineCancel, validateRequestCancel } from '../../src/features/operations/request-domain.ts';
import {readRequestResult} from '../../src/features/operations/request-result.ts';
const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
test('multi-item requests canonicalize decimals and reject duplicate or invalid lines',()=>{
  const lines=[{item_id:a,quantity:'01,250000',expected_unit:'g'},{item_id:b,quantity:'2.0',expected_unit:'pcs'}];
  assert.deepEqual(validateRequest({lines,notes:' Shift pagi '}),{lines:[{...lines[0],quantity:'1.25'},{...lines[1],quantity:'2'}],notes:'Shift pagi'});
  for(const input of [{lines:[]},{lines:[lines[0],lines[0]]},{lines:[{...lines[1],quantity:'1.5'}]},{lines:[{...lines[0],quantity:'0'}]},{lines:[{...lines[0],quantity:1}]},{lines:[{...lines[0],unit_cost:'10'}]},{lines,status:'approved'}])assert.throws(()=>validateRequest(input));
});
test('request acknowledgement is validated before clearing its idempotency journal',()=>{
  const ok={requestId:a,revision:1,committedAt:'2026-11-17T08:00:00Z'};
  assert.deepEqual(readRequestResult(ok),ok);
  for(const value of [null,{}, {...ok,requestId:'bad'},{...ok,revision:2},{...ok,committedAt:'soon'}])assert.throws(()=>readRequestResult(value));
});
test('line decisions require current revision and not-bought reason without allowing status patches',()=>{
  assert.deepEqual(validateDecision({line_id:a,revision:1,decision:'buy'}),{line_id:a,revision:1,decision:'buy',reason:null});
  assert.equal(validateDecision({line_id:b,revision:2,decision:'not_bought',reason:' Tidak tersedia '}).reason,'Tidak tersedia');
  for(const change of [{decision:'not_bought'},{decision:'cancelled'},{revision:0},{revision:'1'},{revision:1.5},{role:'management'}])assert.throws(()=>validateDecision({line_id:a,revision:1,decision:'buy',...change}));
});
test('pending request changes require exact revisions, valid quantities and cancellation reasons',()=>{
 assert.deepEqual(validateRequestLineEdit({line_id:a,revision:2,quantity:'1,5',expected_unit:'g'}),{line_id:a,revision:2,quantity:'1.5',expected_unit:'g'});
 assert.deepEqual(validateRequestLineCancel({line_id:a,revision:2,reason:' Salah jumlah '}),{line_id:a,revision:2,reason:'Salah jumlah'});
 assert.deepEqual(validateRequestCancel({request_id:b,revision:3,reason:' Tidak diperlukan '}),{request_id:b,revision:3,reason:'Tidak diperlukan'});
 for(const payload of [{line_id:a,revision:0,quantity:'1',expected_unit:'g'},{line_id:a,revision:1,quantity:'1.5',expected_unit:'pcs'},{line_id:a,revision:1,quantity:'0',expected_unit:'g'}])assert.throws(()=>validateRequestLineEdit(payload));
 for(const payload of [{line_id:a,revision:1,reason:' '},{line_id:a,revision:'1',reason:'Salah'}])assert.throws(()=>validateRequestLineCancel(payload));
 assert.throws(()=>validateRequestCancel({request_id:b,revision:3,reason:'',role:'management'}));
});
