import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {requireApprovedOperationalTestTarget as validateTarget} from '../../scripts/cloud-target.mjs';const PROJECT_REF=process.env.SUPABASE_PROJECT_REF||"__unset__";
const enabled=process.env.PIKO_ALLOW_DEV_WRITE===PROJECT_REF&&process.env.PIKO_OPERATIONAL_TEST_APPROVAL===PROJECT_REF&&!!process.env.DATABASE_URL;
async function dbTest(action){const db=new pg.Client(validateTarget(process.env));try{await db.connect();return await action(db);}finally{await db.end();}}
async function call(db,user,fn,args){await db.query('begin');try{await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);await db.query('set local role authenticated');const result=await db.query(`select public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args);await db.query('commit');return result.rows[0].result;}catch(error){await db.query('rollback');throw error;}}
async function fixture(db){const users=Object.fromEntries((await db.query("select role,user_id from piko_private.app_users where is_active and provisioning_state='ready' and display_name='Dev '||role")).rows.map(row=>[row.role,row.user_id]));assert.equal(Object.keys(users).length,3);const category=await call(db,users.management,'piko_save_category',[null,'Test request '+randomUUID(),true]);const items=[];for(const unit of ['g','pcs'])items.push(await call(db,users.management,'piko_save_item',[null,category,'T-'+randomUUID(),'Test '+unit,unit,'1',true]));return{users,items,lines:items.map((item_id,index)=>({item_id,quantity:index?'2':'1.25',expected_unit:index?'pcs':'g'}))};}
test('P4 request posting is canonical, atomic, idempotent and stock-neutral',{skip:!enabled},async()=>dbTest(async db=>{
 const{users,items,lines}=await fixture(db),key=randomUUID(),payload={lines,notes:'  Shift pagi  '};
 await assert.rejects(call(db,users.purchaser,'piko_submit_request',[randomUUID(),payload]),{code:'42501'});
 await assert.rejects(call(db,users.barista,'piko_submit_request',[randomUUID(),{lines:[lines[0],lines[0]],notes:null}]));
 await assert.rejects(call(db,users.barista,'piko_submit_request',[randomUUID(),{lines:[{...lines[0],quantity:'1.5',expected_unit:'pcs'}],notes:null}]));
 const created=await call(db,users.barista,'piko_submit_request',[key,payload]);assert.ok(created.requestId);assert.equal(created.revision,1);
 assert.deepEqual(await call(db,users.barista,'piko_submit_request',[key,{lines:[...lines].reverse(),notes:'Shift pagi'}]),created);
 await assert.rejects(call(db,users.barista,'piko_submit_request',[key,{lines:[{...lines[0],quantity:'3'},lines[1]],notes:'Shift pagi'}]),/IDEMPOTENCY_CONFLICT/);
 const operation=await call(db,users.barista,'piko_request_operation',[key]);assert.deepEqual(operation,{status:'committed',result:created});
 const listed=await call(db,users.management,'piko_requests',[created.requestId,0,25]);assert.equal(listed.total,1);assert.equal(listed.rows[0].status,'pending');assert.equal(listed.rows[0].lines.length,2);
 assert.doesNotMatch(JSON.stringify(listed),/unit_cost|avg_cost|inventory_value|valuation/i);
 assert.equal((await db.query('select count(*)::int n from piko_private.inventory_movements where item_id=any($1::uuid[])',[items])).rows[0].n,0);
 assert.equal((await db.query('select count(*)::int n from piko_private.audit_events where action=\'PURCHASE_REQUESTED\' and entity_id=$1',[created.requestId])).rows[0].n,1);
}));
test('P4 per-line decisions require purchaser role, reason, current revision and atomic audit',{skip:!enabled},async()=>dbTest(async db=>{
 const{users,lines}=await fixture(db),request=await call(db,users.barista,'piko_submit_request',[randomUUID(),{lines,notes:null}]);
 const detail=await call(db,users.purchaser,'piko_requests',[request.requestId,0,25]),line=detail.rows[0].lines[0],payload={line_id:line.id,revision:line.revision,decision:'not_bought',reason:'  Tidak tersedia  '};
 await assert.rejects(call(db,users.barista,'piko_decide_request_line',[randomUUID(),payload]),{code:'42501'});
 await assert.rejects(call(db,users.purchaser,'piko_decide_request_line',[randomUUID(),{...payload,reason:'  '}]));
 const key=randomUUID(),decision=await call(db,users.purchaser,'piko_decide_request_line',[key,payload]);assert.equal(decision.revision,2);
 assert.deepEqual(await call(db,users.purchaser,'piko_decide_request_line',[key,payload]),decision);
 await assert.rejects(call(db,users.purchaser,'piko_decide_request_line',[randomUUID(),payload]),/REVISION_CONFLICT|LINE_ALREADY_DECIDED/);
 const updated=await call(db,users.barista,'piko_requests',[request.requestId,0,25]);
 assert.equal(updated.rows[0].lines.find(value=>value.id===line.id).decision,'not_bought');
 assert.equal(updated.rows[0].lines.find(value=>value.id===line.id).reason,'Tidak tersedia');
 assert.equal(updated.rows[0].status,'pending');
 assert.equal((await db.query("select count(*)::int n from piko_private.audit_events where action='PURCHASE_LINE_DECIDED' and entity_id=$1",[line.id])).rows[0].n,1);
}));
test('P4 competing line decisions serialize so only one revision wins',{skip:!enabled},async()=>dbTest(async db=>{
 const{users,lines}=await fixture(db),request=await call(db,users.barista,'piko_submit_request',[randomUUID(),{lines,notes:null}]);
 const line=(await call(db,users.purchaser,'piko_requests',[request.requestId,0,25])).rows[0].lines[0];
 const clients=[new pg.Client(validateTarget(process.env)),new pg.Client(validateTarget(process.env))];
 try{await Promise.all(clients.map(client=>client.connect()));const outcomes=await Promise.allSettled(clients.map((client,index)=>call(client,users.purchaser,'piko_decide_request_line',[randomUUID(),{line_id:line.id,revision:1,decision:index?'buy':'not_bought',reason:index?null:'Tidak tersedia'}])));assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal(outcomes.filter(x=>x.status==='rejected').length,1);}finally{await Promise.all(clients.map(client=>client.end()));}
}));
test('request owner edits and cancels pending lines with revision, ownership and audit enforcement',{skip:!enabled},async()=>dbTest(async db=>{
const{users,lines}=await fixture(db),request=await call(db,users.barista,'piko_submit_request',[randomUUID(),{lines,notes:null}]);
const detail=await call(db,users.barista,'piko_requests',[request.requestId,0,25]),line=detail.rows[0].lines.find(value=>value.base_unit==='g');
assert.equal(detail.rows[0].can_modify,true);
const editKey=randomUUID(),editPayload={line_id:line.id,revision:line.revision,quantity:'1.5',expected_unit:'g'};
 await assert.rejects(call(db,users.purchaser,'piko_edit_request_line',[randomUUID(),editPayload]),{code:'42501'});
const edited=await call(db,users.barista,'piko_edit_request_line',[editKey,editPayload]);assert.equal(edited.quantity,'1.5');
assert.deepEqual(await call(db,users.barista,'piko_edit_request_line',[editKey,editPayload]),edited);
await assert.rejects(call(db,users.barista,'piko_edit_request_line',[randomUUID(),editPayload]),/REVISION_CONFLICT/);
const cancelled=await call(db,users.barista,'piko_cancel_request_line',[randomUUID(),{line_id:line.id,revision:edited.revision,reason:' Salah jumlah '}]);assert.equal(cancelled.cancelled,true);
await assert.rejects(call(db,users.barista,'piko_edit_request_line',[randomUUID(),{...editPayload,revision:cancelled.revision}]),/REQUEST_LINE_NOT_PENDING/);
const updated=await call(db,users.barista,'piko_requests',[request.requestId,0,25]),row=updated.rows[0].lines.find(value=>value.id===line.id);
assert.equal(row.decision,'cancelled');assert.equal(row.reason,'Salah jumlah');
assert.equal((await db.query("select count(*)::int n from piko_private.audit_events where action in ('PURCHASE_REQUEST_LINE_EDITED','PURCHASE_REQUEST_LINE_CANCELLED') and entity_id=$1",[line.id])).rows[0].n,2);
const managementLine=updated.rows[0].lines.find(value=>value.decision==='pending');assert.ok(managementLine);
const managementEdit=await call(db,users.management,'piko_edit_request_line',[randomUUID(),{line_id:managementLine.id,revision:managementLine.revision,quantity:'3',expected_unit:managementLine.base_unit}]);assert.equal(managementEdit.quantity,'3');
}));
test('request owner cancels a whole request only while every line is pending',{skip:!enabled},async()=>dbTest(async db=>{
const{users,lines}=await fixture(db),first=await call(db,users.barista,'piko_submit_request',[randomUUID(),{lines,notes:null}]);
const key=randomUUID(),cancelled=await call(db,users.barista,'piko_cancel_request',[key,{request_id:first.requestId,revision:1,reason:' Salah permintaan '}]);assert.equal(cancelled.cancelled,true);
assert.deepEqual(await call(db,users.barista,'piko_cancel_request',[key,{request_id:first.requestId,revision:1,reason:'Salah permintaan'}]),cancelled);
const cancelledView=await call(db,users.barista,'piko_requests',[first.requestId,0,25]);assert.equal(cancelledView.rows[0].status,'cancelled');assert.equal(cancelledView.rows[0].can_modify,false);assert.ok(cancelledView.rows[0].lines.every(line=>line.decision==='cancelled'));
const second=await call(db,users.barista,'piko_submit_request',[randomUUID(),{lines,notes:null}]),line=(await call(db,users.purchaser,'piko_requests',[second.requestId,0,25])).rows[0].lines[0];
await call(db,users.purchaser,'piko_decide_request_line',[randomUUID(),{line_id:line.id,revision:1,decision:'buy',reason:null}]);
await assert.rejects(call(db,users.barista,'piko_cancel_request',[randomUUID(),{request_id:second.requestId,revision:2,reason:'Terlambat'}]),/REQUEST_NOT_FULLY_PENDING/);
const third=await call(db,users.barista,'piko_submit_request',[randomUUID(),{lines,notes:null}]);
assert.equal((await call(db,users.management,'piko_requests',[third.requestId,0,25])).rows[0].can_modify,true);
assert.equal((await call(db,users.management,'piko_cancel_request',[randomUUID(),{request_id:third.requestId,revision:1,reason:'Koreksi Management'}])).cancelled,true);
}));
test('owner edit and purchaser decision serialize so one pending-line mutation wins',{skip:!enabled},async()=>dbTest(async db=>{
const{users,lines}=await fixture(db),request=await call(db,users.barista,'piko_submit_request',[randomUUID(),{lines,notes:null}]);
const line=(await call(db,users.barista,'piko_requests',[request.requestId,0,25])).rows[0].lines.find(value=>value.base_unit==='g');
const clients=[new pg.Client(validateTarget(process.env)),new pg.Client(validateTarget(process.env))];
try{await Promise.all(clients.map(client=>client.connect()));const outcomes=await Promise.allSettled([
call(clients[0],users.barista,'piko_edit_request_line',[randomUUID(),{line_id:line.id,revision:1,quantity:'2.5',expected_unit:'g'}]),
call(clients[1],users.purchaser,'piko_decide_request_line',[randomUUID(),{line_id:line.id,revision:1,decision:'buy',reason:null}]),
]);assert.equal(outcomes.filter(value=>value.status==='fulfilled').length,1);assert.equal(outcomes.filter(value=>value.status==='rejected').length,1);
}finally{await Promise.all(clients.map(client=>client.end()));}
}));
