import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { requireApprovedOperationalTestTarget as validateTarget } from '../../scripts/cloud-target.mjs';const PROJECT_REF=process.env.SUPABASE_PROJECT_REF||"__unset__";

// Uses uniquely named synthetic records in a rolled-back transaction on the approved dev target.
const enabled=process.env.PIKO_ALLOW_DEV_WRITE===PROJECT_REF&&process.env.PIKO_OPERATIONAL_TEST_APPROVAL===PROJECT_REF&&Boolean(process.env.DATABASE_URL);
test('Management reports retain exact known/unknown values, use one valuation generation, and deny other roles',{skip:!enabled},async()=>{
 const db=new pg.Client(validateTarget(process.env));await db.connect();
 try{
  await db.query('begin');
  const actors=(await db.query("select role,user_id from piko_private.app_users where is_active and provisioning_state='ready' and display_name='Dev '||role")).rows;
  const management=actors.find(a=>a.role==='management')?.user_id,barista=actors.find(a=>a.role==='barista')?.user_id,purchaser=actors.find(a=>a.role==='purchaser')?.user_id;
  assert.ok(management&&barista&&purchaser);
  async function rpc(actor,name,args){
   await db.query('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,true)",[actor]);await db.query('set local role authenticated');
   return (await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args)).rows[0].result;
  }
  const suffix=randomUUID(),category=await rpc(management,'piko_save_category',[null,'Report '+suffix,true]);
  const known=await rpc(management,'piko_save_item',[null,category,'R-'+suffix,'Report known '+suffix,'g','0',true]);
  const unknown=await rpc(management,'piko_save_item',[null,category,'U-'+suffix,'Report unknown '+suffix,'g','0',true]);
  await rpc(management,'piko_opening',[randomUUID(),known,'0','g',null,null]);
  await rpc(management,'piko_opening',[randomUUID(),unknown,'2','g',null,null]);
  const knownRequest=await rpc(barista,'piko_submit_request',[randomUUID(),{lines:[{item_id:known,quantity:'0.000003',expected_unit:'g'}],notes:null}]);
  const knownRequestLine=(await rpc(purchaser,'piko_requests',[knownRequest.requestId,0,25])).rows[0].lines[0];
  await rpc(purchaser,'piko_decide_request_line',[randomUUID(),{line_id:knownRequestLine.id,revision:knownRequestLine.revision,decision:'buy',reason:null}]);
  const knownPurchase=await rpc(purchaser,'piko_create_purchase',[randomUUID(),{request_id:knownRequest.requestId,supplier:'Synthetic precision supplier',reference_no:null,notes:null,lines:[{request_line_id:knownRequestLine.id,quantity:'0.000003',expected_unit:'g',unit_price:'0.000000000001'}]}]);
  const knownPurchaseLine=(await rpc(purchaser,'piko_purchases',[knownPurchase.purchaseId,0,25])).rows[0].lines[0];
  await rpc(purchaser,'piko_post_receiving',[randomUUID(),{purchase_id:knownPurchase.purchaseId,lines:[{purchase_line_id:knownPurchaseLine.id,revision:knownPurchaseLine.revision,quantity:'0.000003',expected_unit:'g'}],over_receive_reason:null}]);
  await rpc(barista,'piko_post_usage',[randomUUID(),{item_id:known,quantity:'0.000001',expected_unit:'g',kind:'WASTE',reason:'OTHER',note:'Synthetic report fixture',source:null,reference:null,window_start:null,window_end:null}]);
  await db.query('reset role');const today=(await db.query("select (now() at time zone 'Asia/Makassar')::date::text today")).rows[0].today;
  const correctionSource=(await db.query("select m.id,b.valuation_revision,b.valuation_generation from piko_private.inventory_movements m join piko_private.stock_balances b on b.item_id=m.item_id where m.item_id=$1 and m.movement_type='RECEIVING'",[known])).rows[0];
  const physicalSql='select id::text,movement_type,delta_base_qty::text,posted_at::text from piko_private.inventory_movements where item_id=$1 order by id';
  const physicalBefore=(await db.query(physicalSql,[known])).rows;
  const stockBefore=await rpc(management,'piko_management_reports',['stock',today,today,0,100,null,null]);
  assert.equal(stockBefore.rows.find(r=>r.item_id===known).value,'0.000000000000000002');
  const wasteBefore=await rpc(management,'piko_management_reports',['waste',today,today,0,100,null,null]);
  assert.equal(wasteBefore.rows.find(r=>r.item_id===known).value,'0.000000000000000001');
  await rpc(management,'piko_correct_valuation',[randomUUID(),{movement_id:correctionSource.id,revision:Number(correctionSource.valuation_revision),new_unit_cost:'0.000000000002',reason:'Synthetic correction generation fixture'}]);
  await db.query('reset role');
  assert.deepEqual((await db.query(physicalSql,[known])).rows,physicalBefore);
  const generation=(await db.query('select valuation_generation from piko_private.stock_balances where item_id=$1',[known])).rows[0].valuation_generation;
  assert.equal(BigInt(generation),BigInt(correctionSource.valuation_generation)+1n);
  const args=['stock',today,today,0,100,null,null];
  const stock=await rpc(management,'piko_management_reports',args);
  assert.equal(stock.rows.find(r=>r.item_id===known).value,'0.000000000000000004');
  assert.equal(stock.rows.find(r=>r.item_id===unknown).value,null);
  assert.ok(stock.summary.missing_cost_count>=1);
  const waste=await rpc(management,'piko_management_reports',['waste',today,today,0,100,null,null]);
  assert.equal(waste.rows.find(r=>r.item_id===known).value,'0.000000000000000002');
  assert.equal(waste.rows.find(r=>r.item_id===known).quantity,'0.000001');
  assert.equal(waste.rows.filter(r=>r.item_id===known).length,1);
  assert.equal(waste.item_totals.find(r=>r.item_id===known).quantity,'0.000001');
  assert.equal(waste.item_totals.find(r=>r.item_id===known).known_value,'0.000000000000000002');
  await db.query('reset role');const previous=(await db.query("select ((now() at time zone 'Asia/Makassar')::date-1)::text as day")).rows[0].day;
  const before=await rpc(management,'piko_management_reports',['stock',previous,previous,0,100,null,null]);assert.equal(before.rows.some(r=>r.item_id===known),false);
  const request=await rpc(barista,'piko_submit_request',[randomUUID(),{lines:[{item_id:unknown,quantity:'3',expected_unit:'g'}],notes:null}]);
  const requestLine=(await rpc(purchaser,'piko_requests',[request.requestId,0,25])).rows[0].lines[0];
  await rpc(purchaser,'piko_decide_request_line',[randomUUID(),{line_id:requestLine.id,revision:requestLine.revision,decision:'buy',reason:null}]);
  const purchase=await rpc(purchaser,'piko_create_purchase',[randomUUID(),{request_id:request.requestId,supplier:'Synthetic report supplier',reference_no:null,notes:null,lines:[{request_line_id:requestLine.id,quantity:'3',expected_unit:'g',unit_price:'2'}]}]);
  const purchaseLine=(await rpc(purchaser,'piko_purchases',[purchase.purchaseId,0,25])).rows[0].lines[0];
  await rpc(purchaser,'piko_post_receiving',[randomUUID(),{purchase_id:purchase.purchaseId,lines:[{purchase_line_id:purchaseLine.id,revision:purchaseLine.revision,quantity:'1',expected_unit:'g'}],over_receive_reason:null}]);
  const purchases=await rpc(management,'piko_management_reports',['purchases',today,today,0,100,null,null]);
  assert.equal(purchases.rows.find(r=>r.source_id===knownPurchase.purchaseId&&r.kind==='ORDERED').value,'0.000000000000000003');
  assert.equal(purchases.rows.find(r=>r.source_id===knownPurchase.purchaseId&&r.kind==='RECEIVED').value,'0.000000000000000006');
  assert.equal(purchases.rows.find(r=>r.source_id===purchase.purchaseId&&r.kind==='ORDERED').value,'6');
  assert.equal(purchases.rows.find(r=>r.source_id===purchase.purchaseId&&r.kind==='RECEIVED').value,'2');
  await rpc(barista,'piko_post_usage',[randomUUID(),{item_id:known,quantity:'0.000001',expected_unit:'g',kind:'NON_SALE_USAGE',reason:'ROUTINE',note:null,source:null,reference:null,window_start:null,window_end:null}]);
  const consumption=await rpc(management,'piko_management_reports',['consumption',today,today,0,100,null,null]);
  assert.equal(consumption.rows.find(r=>r.item_id===known).value,'0.000000000000000002');
  assert.equal(consumption.rows.some(r=>r.kind==='WASTE'),false);
  const count=await rpc(barista,'piko_count_create',[randomUUID(),{item_ids:[known]}]);
  const updated=await rpc(barista,'piko_count_update',[randomUUID(),{count_id:count.id,revision:1,item_id:known,physical_qty:'0.000002'}]);
  const submitted=await rpc(barista,'piko_count_submit',[randomUUID(),{count_id:count.id,revision:updated.revision}]);
  const approved=await rpc(management,'piko_count_approve',[randomUUID(),{count_id:count.id,revision:submitted.revision,costs:[{item_id:known,unit_cost:'0.000000000002'}]}]);
  await rpc(management,'piko_count_post',[randomUUID(),{count_id:count.id,revision:approved.revision}]);
  const draft=await rpc(barista,'piko_count_create',[randomUUID(),{item_ids:[unknown]}]);
  const variance=await rpc(management,'piko_management_reports',['variance',today,today,0,100,null,null]);
  assert.equal(variance.rows.find(r=>r.source_id===count.id).quantity,'0.000001');
  assert.equal(variance.rows.find(r=>r.source_id===count.id).value,'0.000000000000000002');
  assert.equal(variance.rows.some(r=>r.source_id===draft.id),false);
  const audit=await rpc(management,'piko_management_reports',['audit',today,today,0,100,management,'COUNT_POSTED']);
  assert.ok(audit.rows.some(r=>r.source_id===count.id));
  for(const row of audit.rows){assert.equal(row.actor_id,management);assert.equal(row.kind,'COUNT_POSTED');assert.equal(Object.hasOwn(row,'metadata'),false);}
  for(const kind of ['purchases','consumption','variance','audit']){
   const result=await rpc(management,'piko_management_reports',[kind,today,today,0,1,null,null]);assert.ok(result.rows.length<=1);assert.equal(result.report,kind);
  }
  for(const actor of [barista,purchaser]){
   await db.query('savepoint denied');
   await assert.rejects(rpc(actor,'piko_management_reports',args),/FORBIDDEN/);
   await db.query('rollback to savepoint denied');
  }
  await db.query('savepoint invalid');await assert.rejects(rpc(management,'piko_management_reports',['stock','2026-01-01','2028-01-01',0,25,null,null]),/INVALID_REPORT/);await db.query('rollback to savepoint invalid');
  await db.query('reset role');
  const grants=(await db.query("select has_function_privilege('anon','public.piko_management_reports(text,date,date,integer,integer,uuid,text)','execute') anonymous, has_function_privilege('authenticated','public.piko_management_reports(text,date,date,integer,integer,uuid,text)','execute') authenticated")).rows[0];
  assert.deepEqual(grants,{anonymous:false,authenticated:true});
 }finally{await db.query('rollback');await db.end();}
});
