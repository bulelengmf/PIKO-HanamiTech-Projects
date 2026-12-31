import{test}from'node:test';
import assert from'node:assert/strict';
import{randomUUID}from'node:crypto';
import pg from'pg';
import{requireDisposableTestTarget}from'../../scripts/cloud-target.mjs';const PROJECT_REF=process.env.SUPABASE_PROJECT_REF||"__unset__";
const enabled=process.env.PIKO_ALLOW_DEV_WRITE===PROJECT_REF&&!!process.env.DATABASE_URL;
async function connect(){const db=new pg.Client(requireDisposableTestTarget(process.env));await db.connect();return db;}
async function addUser(db,role){const user_id=randomUUID();await db.query('insert into auth.users(id,email) values($1,$2)',[user_id,`synthetic-${user_id}@example.invalid`]);await db.query("insert into piko_private.app_users(user_id,role,display_name,is_active,provisioning_state) values($1,$2,'Test account',true,'ready')",[user_id,role]);return user_id;}
async function invoke(db,user,fn,args=[]){await db.query('savepoint account_call');try{await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);await db.query('set local role authenticated');const result=(await db.query(`select public.${fn}(${args.map((_,i)=>`$${i+1}`).join(',')}) result`,args)).rows[0].result;await db.query('reset role');await db.query('release savepoint account_call');return result;}catch(error){await db.query('rollback to savepoint account_call');await db.query('release savepoint account_call');throw error;}}

test('account changes enforce role, matching identity, revision, canonical retry and audit',{skip:!enabled},async()=>{
 const db=await connect();try{await db.query('begin');const manager=await addUser(db,'management'),employee=await addUser(db,'barista');
  for(const role of ['barista','purchaser']){const user=await addUser(db,role);await assert.rejects(invoke(db,user,'piko_users'),{code:'42501'});await assert.rejects(invoke(db,user,'piko_update_user',[randomUUID(),{user_id:employee,role:'purchaser',is_active:true,revision:1,reason:'Test'}]),{code:'42501'});}
  const key=randomUUID(),payload={user_id:employee.toUpperCase(),role:'purchaser',is_active:false,revision:1,reason:'  Perubahan tugas  '};
  const changed=await invoke(db,manager,'piko_update_user',[key,payload]);assert.equal(changed.revision,2);assert.equal(changed.is_active,false);
  assert.deepEqual(await invoke(db,manager,'piko_update_user',[key,{...payload,user_id:employee,reason:'Perubahan tugas'}]),changed);
  await assert.rejects(invoke(db,manager,'piko_update_user',[key,{...payload,role:'management'}]),/IDEMPOTENCY_CONFLICT/);
  await assert.rejects(invoke(db,manager,'piko_update_user',[randomUUID(),payload]),/REVISION_CONFLICT/);
  for(const change of [{role:'admin'},{is_active:'false'},{reason:''},{revision:0},{password:'hidden'}])await assert.rejects(invoke(db,manager,'piko_update_user',[randomUUID(),{...payload,...change}]));
  const listed=await invoke(db,manager,'piko_users');assert.equal(listed.find(user=>user.user_id===employee).role,'purchaser');assert.doesNotMatch(JSON.stringify(listed),/encrypted_password|raw_app_meta_data|token/);
  const events=(await db.query("select actor_id,metadata from piko_private.audit_events where entity_id=$1 and action='USER_UPDATED'",[employee])).rows;assert.equal(events.length,1);assert.equal(events[0].actor_id,manager);assert.equal(events[0].metadata.reason,'Perubahan tugas');assert.deepEqual(events[0].metadata.before,{role:'barista',is_active:true,revision:1});assert.deepEqual(events[0].metadata.after,{role:'purchaser',is_active:false,revision:2});
  await db.query("update piko_private.app_users set provisioning_state='review-required' where user_id=$1",[employee]);await assert.rejects(invoke(db,manager,'piko_update_user',[randomUUID(),{...payload,user_id:employee,revision:2,is_active:true}]),/USER_IDENTITY_NOT_READY/);
  await db.query("update piko_private.app_users set provisioning_state='ready' where user_id=$1",[employee]);await db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[employee]);await assert.rejects(invoke(db,manager,'piko_update_user',[randomUUID(),{...payload,user_id:employee,revision:2,is_active:true}]),/USER_IDENTITY_NOT_READY/);
 }finally{await db.query('rollback');await db.end();}
});

test('the last usable Management cannot be disabled or demoted',{skip:!enabled},async()=>{
 const db=await connect();try{await db.query('begin');await db.query("update piko_private.app_users set is_active=false where role='management'");const manager=await addUser(db,'management');
  for(const change of [{role:'management',is_active:false},{role:'barista',is_active:true}])await assert.rejects(invoke(db,manager,'piko_update_user',[randomUUID(),{user_id:manager,revision:1,reason:'Test last manager',...change}]),/LAST_MANAGEMENT/);
  const unavailable=await addUser(db,'management');await db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[unavailable]);await assert.rejects(invoke(db,manager,'piko_update_user',[randomUUID(),{user_id:manager,role:'management',is_active:false,revision:1,reason:'Test unavailable backup'}]),/LAST_MANAGEMENT/);
 }finally{await db.query('rollback');await db.end();}
});

test('concurrent self-deactivations leave one active Management',{skip:!enabled},async()=>{
 const db=await connect();const clients=[];let previous=[],managers=[];
 try{
  await db.query('begin');previous=(await db.query("select user_id,is_active from piko_private.app_users where role='management' for update")).rows;
  await db.query("update piko_private.app_users set is_active=false where role='management'");managers=[await addUser(db,'management'),await addUser(db,'management')];await db.query('commit');
  clients.push(await connect(),await connect());
  const results=await Promise.allSettled(clients.map(async(client,index)=>{await client.query('begin');try{const value=await invoke(client,managers[index],'piko_update_user',[randomUUID(),{user_id:managers[index],role:'management',is_active:false,revision:1,reason:'Concurrent synthetic test'}]);await client.query('commit');return value;}catch(error){await client.query('rollback');throw error;}}));
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);assert.equal(results.filter(result=>result.status==='rejected'&&/LAST_MANAGEMENT/.test(result.reason.message)).length,1);
  assert.equal((await db.query("select count(*)::int n from piko_private.app_users where user_id=any($1::uuid[]) and is_active",[managers])).rows[0].n,1);
 }finally{
  await Promise.all(clients.map(client=>client.end()));await db.query('rollback');await db.query('begin');
  for(const user of previous)await db.query('update piko_private.app_users set is_active=$2 where user_id=$1',[user.user_id,user.is_active]);
  if(managers.length)await db.query('update piko_private.app_users set is_active=false where user_id=any($1::uuid[])',[managers]);await db.query('commit');await db.end();
 }
});
