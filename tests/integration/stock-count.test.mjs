import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { requireApprovedOperationalTestTarget as validateTarget } from '../../scripts/cloud-target.mjs';const PROJECT_REF=process.env.SUPABASE_PROJECT_REF||"__unset__";

const enabled=process.env.PIKO_ALLOW_DEV_WRITE===PROJECT_REF&&process.env.PIKO_OPERATIONAL_TEST_APPROVAL===PROJECT_REF&&Boolean(process.env.DATABASE_URL);
async function rpc(db,user,name,args){
  await db.query('begin');
  try{
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);
    await db.query('set local role authenticated');
    const result=await db.query(`select public.${name}(${args.map((_,index)=>'$'+(index+1)).join(',')}) result`,args);
    await db.query('commit');
    return result.rows[0].result;
  }catch(error){await db.query('rollback');throw error;}
}

test('stock count draft snapshots quantity and revision without posting stock',{skip:!enabled},async()=>{
  const db=new pg.Client(validateTarget(process.env));
  await db.connect();
  try{
    const actors=(await db.query("select role,user_id from piko_private.app_users where is_active and provisioning_state='ready' and display_name='Dev '||role")).rows;
    const barista=actors.find(actor=>actor.role==='barista')?.user_id;
    const management=actors.find(actor=>actor.role==='management')?.user_id;
    assert.ok(barista&&management);
    const category=await rpc(db,management,'piko_save_category',[null,'Test count '+randomUUID(),true]);
    const item=await rpc(db,management,'piko_save_item',[null,category,'T-'+randomUUID(),'Test count item','pcs','0',true]);
    await rpc(db,management,'piko_opening',[randomUUID(),item,'3','pcs']);
    const draft=await rpc(db,barista,'piko_count_create',[randomUUID(),{item_ids:[item]}]);
    assert.equal(draft.status,'draft');
    assert.deepEqual(draft.lines.map(line=>({item_id:line.item_id,system_qty_snapshot:line.system_qty_snapshot,stock_revision_snapshot:line.stock_revision_snapshot})),[{item_id:item,system_qty_snapshot:'3',stock_revision_snapshot:1}]);
    assert.equal((await db.query('select qty_base::text from piko_private.stock_balances where item_id=$1',[item])).rows[0].qty_base,'3.000000');
  }finally{await db.end();}
});

test('stale second line rejects multi-line posting without changing the first line',{skip:!enabled},async()=>{
  const db=new pg.Client(validateTarget(process.env));await db.connect();
  try{
    const actors=(await db.query("select role,user_id from piko_private.app_users where is_active and provisioning_state='ready' and display_name='Dev '||role")).rows;
    const barista=actors.find(actor=>actor.role==='barista')?.user_id,management=actors.find(actor=>actor.role==='management')?.user_id;
    assert.ok(barista&&management);
    const category=await rpc(db,management,'piko_save_category',[null,'Test count '+randomUUID(),true]);
    const items=[];
    for(let index=0;index<2;index++){
      const item=await rpc(db,management,'piko_save_item',[null,category,'T-'+randomUUID(),'Count rollback '+index,'pcs','0',true]);
      await rpc(db,management,'piko_opening',[randomUUID(),item,'3','pcs']);items.push(item);
    }
 const draft=await rpc(db,barista,'piko_count_create',[randomUUID(),{item_ids:items}]);
 let revision=(await db.query('select revision from piko_private.stock_counts where id=$1',[draft.id])).rows[0].revision;
 for(const item of items){const updated=await rpc(db,barista,'piko_count_update',[randomUUID(),{count_id:draft.id,revision,item_id:item,physical_qty:'4'}]);revision=updated.revision;}
    const submitted=await rpc(db,barista,'piko_count_submit',[randomUUID(),{count_id:draft.id,revision}]);
    const approved=await rpc(db,management,'piko_count_approve',[randomUUID(),{count_id:draft.id,revision:submitted.revision,costs:items.map(item_id=>({item_id,unit_cost:'5'}))}]);
    await rpc(db,barista,'piko_post_usage',[randomUUID(),{item_id:items[1],quantity:'1',expected_unit:'pcs',kind:'NON_SALE_USAGE',reason:'ROUTINE',note:null,source:null,reference:null,window_start:null,window_end:null}]);
    await assert.rejects(rpc(db,management,'piko_count_post',[randomUUID(),{count_id:draft.id,revision:approved.revision}]),/STALE_COUNT/);
    const result=await rpc(db,management,'piko_counts',[draft.id,0,25]);
    assert.equal(result.status,'approved');
    assert.deepEqual(result.lines.map(line=>line.adjustment_movement_id),[null,null]);
    assert.equal((await db.query('select qty_base::text from piko_private.stock_balances where item_id=$1',[items[0]])).rows[0].qty_base,'3.000000');
    assert.equal((await db.query("select count(*)::int n from piko_private.inventory_movements where item_id=any($1::uuid[]) and movement_type like 'COUNT%'",[items])).rows[0].n,0);
  }finally{await db.end();}
});

test('count approval binds reviewed cost and revision; posting changes physical and valuation ledgers once',{skip:!enabled},async()=>{
  const db=new pg.Client(validateTarget(process.env));await db.connect();
  try{
    const actors=(await db.query("select role,user_id from piko_private.app_users where is_active and provisioning_state='ready' and display_name='Dev '||role")).rows;
    const barista=actors.find(actor=>actor.role==='barista')?.user_id,management=actors.find(actor=>actor.role==='management')?.user_id;
    assert.ok(barista&&management);
    const category=await rpc(db,management,'piko_save_category',[null,'Test count '+randomUUID(),true]);
    const item=await rpc(db,management,'piko_save_item',[null,category,'T-'+randomUUID(),'Count positive','pcs','0',true]);
    await rpc(db,management,'piko_opening',[randomUUID(),item,'0','pcs']);
    const draft=await rpc(db,barista,'piko_count_create',[randomUUID(),{item_ids:[item]}]);
    await assert.rejects(rpc(db,barista,'piko_count_update',[randomUUID(),{count_id:draft.id,revision:1,item_id:item,physical_qty:'-1'}]),/INVALID_QUANTITY/);
    const updated=await rpc(db,barista,'piko_count_update',[randomUUID(),{count_id:draft.id,revision:1,item_id:item,physical_qty:'2'}]);
    assert.equal(updated.status,'draft');
    await assert.rejects(rpc(db,barista,'piko_count_approve',[randomUUID(),{count_id:draft.id,revision:2,costs:[{item_id:item,unit_cost:'5'}]}]),{code:'42501'});
    const submitKey=randomUUID(),submitPayload={count_id:draft.id,revision:2};
    const submitted=await rpc(db,barista,'piko_count_submit',[submitKey,submitPayload]);
    assert.equal(submitted.status,'submitted');
    assert.deepEqual(await rpc(db,barista,'piko_count_submit',[submitKey,submitPayload]),submitted);
    await assert.rejects(rpc(db,barista,'piko_count_submit',[submitKey,{...submitPayload,revision:1}]),/IDEMPOTENCY_CONFLICT/);
    await assert.rejects(rpc(db,management,'piko_count_approve',[randomUUID(),{count_id:draft.id,revision:3,costs:[]}]),/COUNT_COST_REQUIRED/);
    const approval=await rpc(db,management,'piko_count_approve',[randomUUID(),{count_id:draft.id,revision:3,costs:[{item_id:item,unit_cost:'5'}]}]);
    assert.equal(approval.status,'approved');
    const baristaView=await rpc(db,barista,'piko_counts',[draft.id,0,25]);
    assert.equal(Object.hasOwn(baristaView.lines[0],'positive_unit_cost'),false);
    const peer=new pg.Client(validateTarget(process.env));await peer.connect();
    let posted;try{
      const key=randomUUID(),payload={count_id:draft.id,revision:4};
      const outcomes=await Promise.all([rpc(db,management,'piko_count_post',[key,payload]),rpc(peer,management,'piko_count_post',[key,payload])]);
      assert.deepEqual(outcomes[0],outcomes[1]);posted=outcomes[0];
    }finally{await peer.end();}
    assert.equal(posted.status,'posted');
    assert.equal((await db.query('select qty_base::text,inventory_value::text,avg_cost::text from piko_private.stock_balances where item_id=$1',[item])).rows[0].qty_base,'2.000000');
    assert.equal((await db.query('select inventory_value::text from piko_private.stock_balances where item_id=$1',[item])).rows[0].inventory_value,'10.000000000000000000');
    assert.equal((await db.query("select count(*)::int count from piko_private.inventory_movements where item_id=$1 and movement_type='COUNT_POSITIVE'",[item])).rows[0].count,1);
    assert.deepEqual(await rpc(db,management,'piko_count_post',[posted.posting_key,{count_id:draft.id,revision:4}]),posted);
    await assert.rejects(rpc(db,management,'piko_count_post',[posted.posting_key,{count_id:draft.id,revision:3}]),/IDEMPOTENCY_CONFLICT/);
    assert.equal((await db.query("select count(*)::int count from piko_private.valuation_events v join piko_private.inventory_movements m on m.id=v.movement_id where m.item_id=$1 and m.movement_type='COUNT_POSITIVE'",[item])).rows[0].count,1);
    const loss=await rpc(db,barista,'piko_count_create',[randomUUID(),{item_ids:[item]}]);
    await rpc(db,barista,'piko_count_update',[randomUUID(),{count_id:loss.id,revision:1,item_id:item,physical_qty:'1'}]);
    await rpc(db,barista,'piko_count_submit',[randomUUID(),{count_id:loss.id,revision:2}]);
    await rpc(db,management,'piko_count_approve',[randomUUID(),{count_id:loss.id,revision:3,costs:[]}]);
    await rpc(db,management,'piko_count_post',[randomUUID(),{count_id:loss.id,revision:4}]);
    const valued=(await db.query('select qty_base::text qty,inventory_value::text value,avg_cost::text average from piko_private.stock_balances where item_id=$1',[item])).rows[0];
    assert.deepEqual(valued,{qty:'1.000000',value:'5.000000000000000000',average:'5.000000000000000000000000000000'});
    const audit=await rpc(db,management,'piko_count_audit',[draft.id]);
    assert.deepEqual(audit.map(event=>event.action),['COUNT_DRAFT_CREATED','COUNT_LINE_UPDATED','COUNT_SUBMITTED','COUNT_APPROVED','STOCK_POSTED','COUNT_POSTED']);
    await assert.rejects(rpc(db,barista,'piko_count_audit',[draft.id]),{code:'42501'});
  }finally{await db.end();}
});

test('stale snapshot blocks submission; unknown-cost loss posts without inventing value',{skip:!enabled},async()=>{
 const db=new pg.Client(validateTarget(process.env));await db.connect();
 try{
  const users=Object.fromEntries((await db.query("select role,user_id from piko_private.app_users where is_active and provisioning_state='ready' and display_name='Dev '||role")).rows.map(row=>[row.role,row.user_id]));
  const category=await rpc(db,users.management,'piko_save_category',[null,'Count stale '+randomUUID(),true]);
  const item=await rpc(db,users.management,'piko_save_item',[null,category,'T-'+randomUUID(),'Count unknown','g','0',true]);
  await rpc(db,users.management,'piko_opening',[randomUUID(),item,'3.125','g']);
  const stale=await rpc(db,users.barista,'piko_count_create',[randomUUID(),{item_ids:[item]}]);
  await rpc(db,users.barista,'piko_count_update',[randomUUID(),{count_id:stale.id,revision:1,item_id:item,physical_qty:'2.125'}]);
  await rpc(db,users.barista,'piko_post_usage',[randomUUID(),{item_id:item,quantity:'0.125',expected_unit:'g',kind:'NON_SALE_USAGE',reason:'ROUTINE',note:null,source:null,reference:null,window_start:null,window_end:null}]);
  await assert.rejects(rpc(db,users.barista,'piko_count_submit',[randomUUID(),{count_id:stale.id,revision:2}]),/STALE_COUNT/);
  const fresh=await rpc(db,users.barista,'piko_count_create',[randomUUID(),{item_ids:[item]}]);
  await rpc(db,users.barista,'piko_count_update',[randomUUID(),{count_id:fresh.id,revision:1,item_id:item,physical_qty:'2'}]);
  await rpc(db,users.barista,'piko_count_submit',[randomUUID(),{count_id:fresh.id,revision:2}]);
  await rpc(db,users.management,'piko_count_approve',[randomUUID(),{count_id:fresh.id,revision:3,costs:[]}]);
  await rpc(db,users.management,'piko_count_post',[randomUUID(),{count_id:fresh.id,revision:4}]);
  const balance=(await db.query('select qty_base::text qty,inventory_value,cost_is_complete from piko_private.stock_balances where item_id=$1',[item])).rows[0];
  assert.deepEqual(balance,{qty:'2.000000',inventory_value:null,cost_is_complete:false});
  assert.equal((await db.query("select count(*)::int count from piko_private.inventory_movements where item_id=$1 and movement_type='COUNT_NEGATIVE'",[item])).rows[0].count,1);
  await assert.rejects(rpc(db,users.management,'piko_count_post',[randomUUID(),{count_id:fresh.id,revision:4}]),/COUNT_NOT_APPROVED/);
  const after=await rpc(db,users.barista,'piko_count_create',[randomUUID(),{item_ids:[item]}]);
  await rpc(db,users.barista,'piko_count_update',[randomUUID(),{count_id:after.id,revision:1,item_id:item,physical_qty:'1'}]);
  await rpc(db,users.barista,'piko_count_submit',[randomUUID(),{count_id:after.id,revision:2}]);
  await rpc(db,users.management,'piko_count_approve',[randomUUID(),{count_id:after.id,revision:3,costs:[]}]);
  await db.query('update piko_private.stock_count_lines set physical_qty=1.25 where count_id=$1',[after.id]);
  await assert.rejects(rpc(db,users.management,'piko_count_post',[randomUUID(),{count_id:after.id,revision:4}]),/COUNT_CHANGED/);
  await db.query('update piko_private.stock_count_lines set physical_qty=1 where count_id=$1',[after.id]);
  await rpc(db,users.barista,'piko_post_usage',[randomUUID(),{item_id:item,quantity:'0.5',expected_unit:'g',kind:'NON_SALE_USAGE',reason:'ROUTINE',note:null,source:null,reference:null,window_start:null,window_end:null}]);
  await assert.rejects(rpc(db,users.management,'piko_count_post',[randomUUID(),{count_id:after.id,revision:4}]),/STALE_COUNT/);
  assert.equal((await db.query('select status from piko_private.stock_counts where id=$1',[after.id])).rows[0].status,'approved');
 }finally{await db.end();}
});

test('management cannot approve its own physical count',{skip:!enabled},async()=>{
 const db=new pg.Client(validateTarget(process.env));await db.connect();
 try{
  const management=(await db.query("select user_id from piko_private.app_users where role='management' and is_active and provisioning_state='ready' and display_name='Dev management'")).rows[0]?.user_id;
  assert.ok(management);
  const category=await rpc(db,management,'piko_save_category',[null,'Self count '+randomUUID(),true]);
  const item=await rpc(db,management,'piko_save_item',[null,category,'T-'+randomUUID(),'Self count item','pcs','0',true]);
  await rpc(db,management,'piko_opening',[randomUUID(),item,'1','pcs']);
  const draft=await rpc(db,management,'piko_count_create',[randomUUID(),{item_ids:[item]}]);
  await rpc(db,management,'piko_count_update',[randomUUID(),{count_id:draft.id,revision:1,item_id:item,physical_qty:'1'}]);
  await rpc(db,management,'piko_count_submit',[randomUUID(),{count_id:draft.id,revision:2}]);
  await assert.rejects(rpc(db,management,'piko_count_approve',[randomUUID(),{count_id:draft.id,revision:3,costs:[]}]),{code:'42501'});
 }finally{await db.end();}
});

test('private count helpers have no direct authenticated execution grant',{skip:!enabled},async()=>{
 const db=new pg.Client(validateTarget(process.env));await db.connect();
 try{
  for(const signature of ['_count_fingerprint(uuid)','_count_fresh(uuid)','_count_result(uuid)']){
   const value=(await db.query('select has_function_privilege($1,$2,$3) granted',['authenticated','piko_private.'+signature,'EXECUTE'])).rows[0].granted;
   assert.equal(value,false,signature);
  }
 }finally{await db.end();}
});

test('count transitions reject missing, null and unsafe revisions before changing state',{skip:!enabled},async()=>{
 const db=new pg.Client(validateTarget(process.env));await db.connect();
 try{
  const users=Object.fromEntries((await db.query("select role,user_id from piko_private.app_users where is_active and provisioning_state='ready' and display_name='Dev '||role")).rows.map(row=>[row.role,row.user_id]));
  assert.ok(users.barista&&users.management);
  const category=await rpc(db,users.management,'piko_save_category',[null,'Count revision '+randomUUID(),true]);
  const item=await rpc(db,users.management,'piko_save_item',[null,category,'T-'+randomUUID(),'Count revision','pcs','0',true]);
  await rpc(db,users.management,'piko_opening',[randomUUID(),item,'0','pcs']);
  const draft=await rpc(db,users.barista,'piko_count_create',[randomUUID(),{item_ids:[item]}]);
  async function rejectInvalid(user,name,payload){
   const before=await rpc(db,users.management,'piko_counts',[draft.id,0,25]);
    const withoutRevision={...payload};delete withoutRevision.revision;
   const invalid=[withoutRevision,{...withoutRevision,unexpected:true},...[
    null,0,-1,1.5,true,[],{},'', '1.0','9007199254740992',9007199254740992,
   ].map(revision=>({...payload,revision})),{...payload,unexpected:true}];
   for(const value of invalid){
    const key=randomUUID();
    await assert.rejects(rpc(db,user,name,[key,value]),/INVALID_COUNT/);
    assert.deepEqual(await rpc(db,users.management,'piko_counts',[draft.id,0,25]),before);
    assert.equal((await db.query("select count(*)::int n from piko_private.posting_operations where kind='count' and idempotency_key=$1",[key])).rows[0].n,0);
   }
  }
  const update={count_id:draft.id,revision:1,item_id:item,physical_qty:'1'};
  await rejectInvalid(users.barista,'piko_count_update',update);
  const updated=await rpc(db,users.barista,'piko_count_update',[randomUUID(),update]);
  await assert.rejects(rpc(db,users.barista,'piko_count_update',[randomUUID(),update]),/REVISION_CONFLICT/);
  const submit={count_id:draft.id,revision:updated.revision};
  await rejectInvalid(users.barista,'piko_count_submit',submit);
  const submitted=await rpc(db,users.barista,'piko_count_submit',[randomUUID(),submit]);
  const approve={count_id:draft.id,revision:submitted.revision,costs:[{item_id:item,unit_cost:'5'}]};
  await rejectInvalid(users.management,'piko_count_approve',approve);
  const approved=await rpc(db,users.management,'piko_count_approve',[randomUUID(),approve]);
  const post={count_id:draft.id,revision:approved.revision};
  await rejectInvalid(users.management,'piko_count_post',post);
  const key=randomUUID(),posted=await rpc(db,users.management,'piko_count_post',[key,post]);
  assert.equal(posted.status,'posted');
  assert.deepEqual(await rpc(db,users.management,'piko_count_post',[key,post]),posted);
  assert.equal((await db.query("select count(*)::int n from piko_private.inventory_movements where item_id=$1 and movement_type='COUNT_POSITIVE'",[item])).rows[0].n,1);
 }finally{await db.end();}
});
