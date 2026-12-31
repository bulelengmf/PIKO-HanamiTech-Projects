import{test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{httpClient}from'../helpers/http-client.mjs';const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "__unset__";
test('P7 scan API finds stable UUID/SKU without exposing stock or valuation',{skip:process.env.PIKO_ALLOW_DEV_WRITE!==PROJECT_REF||!process.env.PIKO_DEV_PASSWORD},async()=>{
 const manager=await httpClient('management'),barista=await httpClient('barista'),purchaser=await httpClient('purchaser');async function data(response){assert.equal(response.status,200,await response.clone().text());return(await response.json()).data;}
 const categoryName='Test barcode '+randomUUID(),category=await data(await manager('categories','POST',{name:categoryName,is_active:true})),sku='T-'+randomUUID(),itemId=await data(await manager('items','POST',{category_id:category,sku,name:'Test barcode lookup',base_unit:'ml',minimum_qty:'0',is_active:true}));
 const byId=await data(await barista('inventory/scan?code='+itemId)),bySku=await data(await purchaser('inventory/scan?code='+encodeURIComponent(sku)));
 assert.deepEqual(byId,bySku);assert.deepEqual(byId,{id:itemId,sku,name:'Test barcode lookup',category:categoryName,base_unit:'ml',is_active:true,label_available:false});
 assert.equal((await barista('inventory/scan?code=missing-'+randomUUID())).status,200);assert.equal((await barista('inventory/scan?code='+itemId+'&extra=x')).status,422);
 assert.doesNotMatch(JSON.stringify(byId),/qty|balance|cost|value|movement/i);
});
