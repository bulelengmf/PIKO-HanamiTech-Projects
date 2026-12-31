import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {httpClient} from '../helpers/http-client.mjs';
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "__unset__";
test('P4 HTTP multi-item request, line decision, recovery and role isolation', {skip:process.env.PIKO_ALLOW_DEV_WRITE!==PROJECT_REF||!process.env.PIKO_DEV_PASSWORD}, async()=>{
  const manager=await httpClient('management'), barista=await httpClient('barista'), purchaser=await httpClient('purchaser');
  async function data(response){assert.equal(response.status,200);return (await response.json()).data;}
  const category=await data(await manager('categories','POST',{name:'Test request '+randomUUID(),is_active:true}));
  const lines=[];
  for(const unit of ['g','pcs']){
    const item=await data(await manager('items','POST',{category_id:category,sku:'T-'+randomUUID(),name:'Test request '+unit,base_unit:unit,minimum_qty:'2',is_active:true}));
    lines.push({item_id:item,quantity:unit==='pcs'?'2':'1,25',expected_unit:unit});
  }
  const key=randomUUID(),payload={lines,notes:'Kebutuhan shift sintetis'};
  const created=await data(await barista('purchase-requests','POST',payload,key));
  assert.ok(created.requestId);
  assert.deepEqual(await data(await barista('purchase-requests','POST',payload,key)),created);
  assert.deepEqual(await data(await barista('operations/request/'+key)),{status:'committed',result:created});
  assert.equal((await purchaser('purchase-requests','POST',payload,randomUUID())).status,403);
  const detail=await data(await purchaser('purchase-requests/'+created.requestId));
  assert.equal(detail.rows[0].lines.length,2);
  assert.equal(detail.rows[0].status,'pending');
  const line=detail.rows[0].lines[0],decision={line_id:line.id,revision:line.revision,decision:'not_bought',reason:'Tidak tersedia'};
  const decisionKey=randomUUID();
  assert.equal((await barista('purchase-requests/decisions','POST',decision,decisionKey)).status,403);
  const decided=await data(await purchaser('purchase-requests/decisions','POST',decision,decisionKey));
  assert.deepEqual(await data(await purchaser('purchase-requests/decisions','POST',decision,decisionKey)),decided);
  assert.equal((await purchaser('purchase-requests/decisions','POST',decision,randomUUID())).status,409);
  assert.equal((await barista('purchase-requests','POST',{...payload,lines:[lines[0],lines[0]]},randomUUID())).status,422);
  const visible=await data(await barista('purchase-requests/'+created.requestId));
  assert.equal(visible.rows[0].lines.find(row=>row.id===line.id).decision,'not_bought');
  assert.doesNotMatch(JSON.stringify(visible),/unit_cost|avg_cost|inventory_value|valuation/i);
});
