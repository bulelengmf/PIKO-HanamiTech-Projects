import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "__unset__";
import { httpClient } from '../helpers/http-client.mjs';

const enabled=process.env.PIKO_ALLOW_DEV_WRITE===PROJECT_REF&&!!process.env.DATABASE_URL&&!!process.env.PIKO_DEV_PASSWORD&&!!process.env.APP_BASE_URL;
test('stock count HTTP enforces role and exposes Draft to creator',{skip:!enabled},async()=>{
 const manager=await httpClient('management'),barista=await httpClient('barista'),purchaser=await httpClient('purchaser');
 try{
  const category=(await (await manager('categories','POST',{name:'Count HTTP '+randomUUID(),is_active:true})).json()).data;
  const item=(await (await manager('items','POST',{category_id:category,sku:'T-'+randomUUID(),name:'Count HTTP',base_unit:'pcs',minimum_qty:'0',is_active:true})).json()).data;
  assert.equal((await manager('inventory/opening-balances','POST',{item_id:item,quantity:'2',expected_unit:'pcs'},randomUUID())).status,200);
  const created=await barista('stock-counts','POST',{item_ids:[item]},randomUUID());assert.equal(created.status,200);
  const draft=(await created.json()).data;
  assert.equal((await purchaser('stock-counts')).status,403);
  assert.equal((await purchaser('stock-counts','POST',{item_ids:[item]},randomUUID())).status,403);
  const detail=await barista('stock-counts/'+draft.id);assert.equal(detail.status,200);
  assert.equal((await detail.json()).data.lines[0].system_qty_snapshot,'2');
  assert.equal((await barista('stock-counts/approve','POST',{count_id:draft.id,revision:1,costs:[]},randomUUID())).status,403);
  for(const revision of [undefined,null,0,1.5,9007199254740992]){
   assert.equal((await barista('stock-counts/lines','POST',{count_id:draft.id,revision,item_id:item,physical_qty:'3'},randomUUID())).status,422);
   assert.equal((await barista('stock-counts/submit','POST',{count_id:draft.id,revision},randomUUID())).status,422);
  }
  const changed=await barista('stock-counts/lines','POST',{count_id:draft.id,revision:1,item_id:item,physical_qty:'3'},randomUUID());assert.equal(changed.status,200);
  assert.equal((await barista('stock-counts/submit','POST',{count_id:draft.id,revision:1},randomUUID())).status,409);
  assert.equal((await barista('stock-counts/submit','POST',{count_id:draft.id,revision:2},randomUUID())).status,200);
  for(const revision of [undefined,null,0,1.5,9007199254740992])
   assert.equal((await manager('stock-counts/approve','POST',{count_id:draft.id,revision,costs:[{item_id:item,unit_cost:'7'}]},randomUUID())).status,422);
  assert.equal((await manager('stock-counts/approve','POST',{count_id:draft.id,revision:3,costs:[{item_id:item,unit_cost:'7'}]},randomUUID())).status,200);
  const masked=(await (await barista('stock-counts/'+draft.id)).json()).data;
  assert.equal(Object.hasOwn(masked.lines[0],'positive_unit_cost'),false);
  for(const revision of [undefined,null,0,1.5,9007199254740992])
   assert.equal((await manager('stock-counts/post','POST',{count_id:draft.id,revision},randomUUID())).status,422);
  const key=randomUUID(),payload={count_id:draft.id,revision:4};
  const posted=await manager('stock-counts/post','POST',payload,key);assert.equal(posted.status,200);
  assert.equal((await posted.json()).data.status,'posted');
  assert.equal((await manager('stock-counts/post','POST',payload,key)).status,200);
  const audit=await manager(`stock-counts/${draft.id}/audit`);assert.equal(audit.status,200);
  assert.ok((await audit.json()).data.some(event=>event.action==='COUNT_POSTED'));
  assert.equal((await barista(`stock-counts/${draft.id}/audit`)).status,403);
 }finally{await Promise.all([manager,barista,purchaser].map(client=>client('auth/logout','POST')));}
});
