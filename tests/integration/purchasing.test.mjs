import{test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import pg from'pg';import{requireApprovedOperationalTestTarget as validateTarget}from'../../scripts/cloud-target.mjs';const PROJECT_REF=process.env.SUPABASE_PROJECT_REF||"__unset__";
const enabled=process.env.PIKO_ALLOW_DEV_WRITE===PROJECT_REF&&process.env.PIKO_OPERATIONAL_TEST_APPROVAL===PROJECT_REF&&!!process.env.DATABASE_URL;
async function dbTest(action){const db=new pg.Client(validateTarget(process.env));try{await db.connect();return await action(db);}finally{await db.end();}}
async function call(db,user,fn,args){await db.query('begin');try{await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);await db.query('set local role authenticated');const r=await db.query(`select public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args);await db.query('commit');return r.rows[0].result;}catch(e){await db.query('rollback');throw e;}}
async function fixture(db,units=['g','pcs']){const users=Object.fromEntries((await db.query("select role,user_id from piko_private.app_users where is_active and provisioning_state='ready' and display_name='Dev '||role")).rows.map(r=>[r.role,r.user_id]));assert.equal(Object.keys(users).length,3);const category=await call(db,users.management,'piko_save_category',[null,'Test purchase '+randomUUID(),true]),items=[];for(const unit of units){const id=await call(db,users.management,'piko_save_item',[null,category,'T-'+randomUUID(),'Test '+unit,unit,'0',true]);await call(db,users.management,'piko_opening',[randomUUID(),id,'0',unit]);items.push(id);}const request=await call(db,users.barista,'piko_submit_request',[randomUUID(),{lines:items.map((item_id,i)=>({item_id,quantity:units[i]==='pcs'?'3':'2',expected_unit:units[i]})),notes:null}]);const detail=(await call(db,users.purchaser,'piko_requests',[request.requestId,0,25])).rows[0];for(const line of detail.lines)await call(db,users.purchaser,'piko_decide_request_line',[randomUUID(),{line_id:line.id,revision:1,decision:'buy',reason:null}]);const refreshed=(await call(db,users.purchaser,'piko_requests',[request.requestId,0,25])).rows[0];const purchase=await call(db,users.purchaser,'piko_create_purchase',[randomUUID(),{request_id:request.requestId,supplier:'Pemasok sintetis',reference_no:null,notes:null,lines:refreshed.lines.map(line=>({request_line_id:line.id,quantity:line.base_unit==='pcs'?'3':'2',expected_unit:line.base_unit,unit_price:line.base_unit==='g'?'1000.125':null}))}]);const order=(await call(db,users.purchaser,'piko_purchases',[purchase.purchaseId,0,25])).rows[0];return{users,items,request,purchase,lines:order.lines};}
test('P5 partial receiving posts the selected line with WAC and preserves unknown cost',{skip:!enabled},async()=>dbTest(async db=>{
 const{users,items,purchase,lines}=await fixture(db),g=lines.find(l=>l.base_unit==='g'),pcs=lines.find(l=>l.base_unit==='pcs');
 await assert.rejects(call(db,users.barista,'piko_create_purchase',[randomUUID(),{}]),{code:'42501'});
await assert.rejects(call(db,users.purchaser,'piko_post_receiving',[randomUUID(),{purchase_id:purchase.purchaseId,lines:[{purchase_line_id:g.id,revision:1,quantity:'0.5',expected_unit:'g'}],over_receive_reason:null}]),{code:'42501'});
const first=await call(db,users.barista,'piko_post_receiving',[randomUUID(),{purchase_id:purchase.purchaseId,lines:[{purchase_line_id:g.id,revision:1,quantity:'0.5',expected_unit:'g'}],over_receive_reason:null}]);assert.equal(first.lines.length,1);
const history=(await call(db,users.barista,'piko_receivables',[purchase.purchaseId,0,25])).rows[0];
assert.equal(history.lines.find(line=>line.id===g.id).receipts[0].received_by,'Dev barista');
assert.equal('unit_price' in history.lines.find(line=>line.id===g.id),false);
assert.equal('received_costs' in history.lines.find(line=>line.id===g.id),false);
assert.equal('closed_reason' in history.lines.find(line=>line.id===g.id),false);
await assert.rejects(call(db,users.purchaser,'piko_receivables',[purchase.purchaseId,0,25]),{code:'42501'});
 let balance=(await db.query('select qty_base::text qty,inventory_value::text value,avg_cost::text average,cost_is_complete complete from piko_private.stock_balances where item_id=$1',[items[0]])).rows[0];assert.deepEqual(balance,{qty:'0.500000',value:'500.062500000000000000',average:'1000.125000000000000000000000000000',complete:true});
const second=await call(db,users.barista,'piko_post_receiving',[randomUUID(),{purchase_id:purchase.purchaseId,lines:[{purchase_line_id:g.id,revision:2,quantity:'0.75',expected_unit:'g'}],over_receive_reason:null}]);assert.equal(second.lines.length,1);
const unknown=await call(db,users.barista,'piko_post_receiving',[randomUUID(),{purchase_id:purchase.purchaseId,lines:[{purchase_line_id:pcs.id,revision:1,quantity:'1',expected_unit:'pcs'}],over_receive_reason:null}]);assert.equal(unknown.lines.length,1);
 balance=(await db.query('select qty_base::text qty,inventory_value::text value,cost_is_complete complete from piko_private.stock_balances where item_id=$1',[items[1]])).rows[0];assert.deepEqual(balance,{qty:'1.000000',value:null,complete:false});
 const status=(await call(db,users.purchaser,'piko_purchases',[purchase.purchaseId,0,25])).rows[0];assert.equal(status.status,'partially_received');assert.equal(status.lines.find(l=>l.id===g.id).received_qty,'1.25');assert.equal(status.lines.find(l=>l.id===g.id).remaining_qty,'0.75');
}));
test('P5 over-receipt requires Management reason and approval before any movement',{skip:!enabled},async()=>dbTest(async db=>{
 const{users,items,purchase,lines}=await fixture(db,['g']),line=lines[0];
 const payload={purchase_id:purchase.purchaseId,lines:[{purchase_line_id:line.id,revision:1,quantity:'2.5',expected_unit:'g'}],over_receive_reason:null};
await assert.rejects(call(db,users.barista,'piko_post_receiving',[randomUUID(),payload]),/OVER_RECEIVING_APPROVAL_REQUIRED/);
 assert.equal((await db.query('select count(*)::int n from piko_private.receivings where purchase_id=$1',[purchase.purchaseId])).rows[0].n,0);
 assert.equal((await db.query('select qty_base::text qty from piko_private.stock_balances where item_id=$1',[items[0]])).rows[0].qty,'0.000000');
 await assert.rejects(call(db,users.management,'piko_post_receiving',[randomUUID(),payload]),/OVER_RECEIVING_REASON_REQUIRED/);
 const approvedPayload={...payload,over_receive_reason:'Pemasok mengganti kemasan; jumlah diverifikasi Management'};const key=randomUUID();
 const result=await call(db,users.management,'piko_post_receiving',[key,approvedPayload]);assert.equal(result.lines.length,1);
 assert.deepEqual(await call(db,users.management,'piko_post_receiving',[key,approvedPayload]),result);
 assert.equal((await db.query("select count(*)::int n from piko_private.approvals where kind='OVER_RECEIVING' and operation_id=(select operation_id from piko_private.receivings where id=$1)",[result.receivingId])).rows[0].n,1);
 await assert.rejects(call(db,users.management,'piko_post_receiving',[key,{...approvedPayload,over_receive_reason:'Alasan lain'}]),/IDEMPOTENCY_CONFLICT/);
}));
test('P5 receiving subset rolls back on stale line and concurrent receipts cannot overpost',{skip:!enabled},async()=>dbTest(async db=>{
 const{users,items,purchase,lines}=await fixture(db),[g,pcs]=lines;
await assert.rejects(call(db,users.barista,'piko_post_receiving',[randomUUID(),{purchase_id:purchase.purchaseId,lines:[{purchase_line_id:g.id,revision:1,quantity:'1',expected_unit:'g'},{purchase_line_id:pcs.id,revision:99,quantity:'1',expected_unit:'pcs'}],over_receive_reason:null}]));
 assert.equal((await db.query('select count(*)::int n from piko_private.receivings where purchase_id=$1',[purchase.purchaseId])).rows[0].n,0);
const clients=[new pg.Client(validateTarget(process.env)),new pg.Client(validateTarget(process.env))];try{await Promise.all(clients.map(c=>c.connect()));const outcomes=await Promise.allSettled(clients.map(c=>call(c,users.barista,'piko_post_receiving',[randomUUID(),{purchase_id:purchase.purchaseId,lines:[{purchase_line_id:g.id,revision:1,quantity:'1.5',expected_unit:'g'}],over_receive_reason:null}])));assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,1);assert.equal(outcomes.filter(o=>o.status==='rejected').length,1);}finally{await Promise.all(clients.map(c=>c.end()));}
 assert.equal((await db.query('select received_qty::text qty from piko_private.purchase_lines where id=$1',[g.id])).rows[0].qty,'1.500000');assert.equal((await db.query('select qty_base::text qty from piko_private.stock_balances where item_id=$1',[items[0]])).rows[0].qty,'1.500000');
}));
test('P5 closing remaining order quantity is Management-only, audited, and leaves posted stock intact',{skip:!enabled},async()=>dbTest(async db=>{
 const{users,items,request,purchase,lines}=await fixture(db,['pcs']),line=lines[0];
await call(db,users.barista,'piko_post_receiving',[randomUUID(),{purchase_id:purchase.purchaseId,lines:[{purchase_line_id:line.id,revision:1,quantity:'1',expected_unit:'pcs'}],over_receive_reason:null}]);
 const payload={purchase_line_id:line.id,revision:2,reason:'Pemasok memastikan sisa tidak dapat dikirim'};
 await assert.rejects(call(db,users.purchaser,'piko_close_purchase_remainder',[randomUUID(),payload]),{code:'42501'});
 await assert.rejects(call(db,users.management,'piko_close_purchase_remainder',[randomUUID(),{...payload,reason:'  '}]));
 const closed=await call(db,users.management,'piko_close_purchase_remainder',[randomUUID(),payload]);assert.equal(closed.remainingClosed,true);
 const read=(await call(db,users.purchaser,'piko_purchases',[purchase.purchaseId,0,25])).rows[0];assert.equal(read.status,'received');assert.equal(read.lines[0].received_qty,'1');assert.equal(read.lines[0].remaining_qty,'0');
 const requestRead=(await call(db,users.barista,'piko_requests',[request.requestId,0,25])).rows[0];assert.equal(requestRead.status,'completed');
 assert.equal((await db.query('select qty_base::text qty from piko_private.stock_balances where item_id=$1',[items[0]])).rows[0].qty,'1.000000');assert.equal((await db.query("select count(*)::int n from piko_private.approvals where kind='CANCEL_REMAINDER' and target_revisions->>$1='2'",[line.id])).rows[0].n,1);
}));
