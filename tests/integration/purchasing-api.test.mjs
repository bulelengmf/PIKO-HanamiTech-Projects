import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {httpClient} from '../helpers/http-client.mjs';
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "__unset__";
const enabled=process.env.PIKO_ALLOW_DEV_WRITE===PROJECT_REF&&process.env.PIKO_OPERATIONAL_TEST_APPROVAL===PROJECT_REF&&!!process.env.PIKO_DEV_PASSWORD&&!!process.env.DATABASE_URL;

test('P5 HTTP order, partial receiving, approval and role isolation',{skip:!enabled},async()=>{
 const manager=await httpClient('management',{operational:true}),barista=await httpClient('barista',{operational:true}),purchaser=await httpClient('purchaser',{operational:true});
 async function data(response){assert.equal(response.status,200,await response.clone().text());return(await response.json()).data;}
 const category=await data(await manager('categories','POST',{name:'Test purchase API '+randomUUID(),is_active:true}));
 const item=await data(await manager('items','POST',{category_id:category,sku:'T-'+randomUUID(),name:'Test receiving API',base_unit:'g',minimum_qty:'0',is_active:true}));
 await data(await manager('inventory/opening-balances','POST',{item_id:item,quantity:'0',expected_unit:'g'},randomUUID()));
 const requestKey=randomUUID(),createdRequest=await data(await barista('purchase-requests','POST',{lines:[{item_id:item,quantity:'2',expected_unit:'g'}],notes:null},requestKey));
 const detail=await data(await purchaser('purchase-requests/'+createdRequest.requestId)),line=detail.rows[0].lines[0];
 await data(await purchaser('purchase-requests/decisions','POST',{line_id:line.id,revision:line.revision,decision:'buy',reason:null},randomUUID()));
 const payload={request_id:createdRequest.requestId,supplier:'Pemasok sintetis',reference_no:null,notes:null,lines:[{request_line_id:line.id,quantity:'2',expected_unit:'g',unit_price:'12.5'}]};
 const purchaseKey=randomUUID(),createdPurchase=await data(await purchaser('purchases','POST',payload,purchaseKey));
 assert.deepEqual(await data(await purchaser('purchases','POST',payload,purchaseKey)),createdPurchase);
const baristaPage=await data(await barista('purchases'));
assert.equal(baristaPage.rows[0].lines[0].unit_price,undefined);
assert.equal(baristaPage.rows[0].lines[0].received_costs,undefined);
assert.equal(baristaPage.rows[0].lines[0].closed_reason,undefined);
 const purchasePage=await data(await purchaser('purchases')),{id:purchaseLineId,revision}=purchasePage.rows[0].lines[0];
 assert.equal(purchasePage.rows[0].lines[0].unit_price,'12.5');
 const partial={purchase_id:createdPurchase.purchaseId,lines:[{purchase_line_id:purchaseLineId,revision,quantity:'0.75',expected_unit:'g'}],over_receive_reason:null};
assert.equal((await purchaser('purchases/receivings','POST',partial,randomUUID())).status,403);
const receivingKey=randomUUID(),receipt=await data(await barista('purchases/receivings','POST',partial,receivingKey));
assert.deepEqual(await data(await barista('purchases/receivings','POST',partial,receivingKey)),receipt);
 const refreshed=await data(await purchaser('purchases/'+createdPurchase.purchaseId));
 assert.equal(refreshed.rows[0].lines[0].received_qty,'0.75');
const receiptHistory=await data(await barista('purchases/'+createdPurchase.purchaseId));
assert.equal(receiptHistory.rows[0].lines[0].receipts[0].received_by,'Dev barista');
 const excessive={purchase_id:createdPurchase.purchaseId,lines:[{purchase_line_id:purchaseLineId,revision:2,quantity:'1.5',expected_unit:'g'}],over_receive_reason:null};
assert.equal((await barista('purchases/receivings','POST',excessive,randomUUID())).status,409);
 const approved={...excessive,over_receive_reason:'Pemasok mengirim jumlah tambahan terverifikasi'};
 const approvedResult=await data(await manager('purchases/receivings','POST',approved,randomUUID()));
 assert.ok(approvedResult.receivingId);
});
