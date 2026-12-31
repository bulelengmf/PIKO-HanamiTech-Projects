// Explicitly approved shared-development run. Never enables the disposable/global test suites.
import pg from 'pg';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {validateTarget,resolveProjectRef,browserTestOrigin} from './cloud-target.mjs';
import {TestScope} from '../tests/helpers/scoped-acceptance.mjs';

const PROJECT_REF=resolveProjectRef(process.env);
assert.equal(process.env.PIKO_APPROVED_SYNTHETIC_WRITE,PROJECT_REF,'Explicit TEST-only approval required');
assert.match(process.env.SUPABASE_SECRET_KEY??'',/^sb_secret_[A-Za-z0-9_-]+$/,'Private TEST provisioning key required');
const origin=browserTestOrigin(process.env),db=new pg.Client(validateTarget(process.env));
const resumed=process.env.PIKO_RESUME_ACCEPTANCE_STATE?JSON.parse(await readFile(process.env.PIKO_RESUME_ACCEPTANCE_STATE,'utf8')):null;
if(resumed)assert.equal(resumed.failure?.protected_records_unchanged,true,'Resume requires verified preserved baseline');
const runPrefix=resumed?.runPrefix??'TEST_'+randomUUID()+'_',scope=new TestScope(runPrefix);
const directory=new URL('../.backups/'+runPrefix+'/',import.meta.url),statePath=new URL('state.json',directory);
const state=resumed??{runPrefix,origin,actors:{},items:[],checks:[],phase:'preflight'};
const baseline=JSON.parse(await readFile(new URL('../.backups/2026-11-20T16-37-10-303Z/protected-baseline.json',import.meta.url),'utf8'));
async function save(){await writeFile(statePath,JSON.stringify(state,null,2),{mode:0o600});}
async function protectedUnchanged(){
 if(state.protectedAccountRevisions){const ids=state.protectedAccountRevisions.map(x=>x.user_id);assert.deepEqual((await db.query('select user_id,revision::text from piko_private.app_users where user_id=any($1::uuid[]) order by user_id',[ids])).rows,state.protectedAccountRevisions,'Protected account revisions changed');}
 const parts=Object.keys(baseline).map(table=>{
  assert.match(table,/^[a-z_]+$/);
  const source=table==='auth_users'?'auth.users':`piko_private."${table}"`;
  const row=table==='app_users'?"to_jsonb(t)-'revision'":'to_jsonb(t)';
  return `select '${table}' name,coalesce(array_agg(md5((${row})::text)),'{}') hashes from ${source} t`;
 });
 for(const row of(await db.query(parts.join(' union all '))).rows){const hashes=[...row.hashes];for(const expected of baseline[row.name]){const at=hashes.indexOf(expected);assert.ok(at>=0,'Protected baseline changed: '+row.name);hashes.splice(at,1);}}
}
async function one(sql,args){const result=await db.query(sql,args);assert.equal(result.rowCount,1,'TEST ownership row required');return result.rows[0];}
function register(kind,id,marker){return scope.register(kind,id,{runPrefix,marker,readConfirmed:true});}
async function actorProof(actor){scope.require('account',actor.id);const row=await one('select u.display_name,a.raw_app_meta_data from piko_private.app_users u join auth.users a on a.id=u.user_id where u.user_id=$1',[actor.id]);assert.equal(row.raw_app_meta_data.piko_test_run,runPrefix);assert.ok(row.display_name.startsWith(runPrefix));}
async function itemProof(id){scope.require('item',id);const row=await one('select name from piko_private.items where id=$1',[id]);assert.ok(row.name.startsWith(runPrefix));}
async function mutationProof(actor,path,body){
 await actorProof(actor);
 if(path==='auth/login'||path==='auth/logout'||path==='auth/refresh')return;
 if(path==='categories'){assert.ok(body.name.startsWith(runPrefix));assert.equal(body.id,undefined);return;}
 if(path==='items'){scope.require('category',body.category_id);assert.ok((await one('select name from piko_private.categories where id=$1',[body.category_id])).name.startsWith(runPrefix));assert.ok(body.name.startsWith(runPrefix));assert.equal(body.id,undefined);return;}
 if(path==='inventory/opening-balances'||path==='inventory/usages'){await itemProof(body.item_id);return;}
 if(path==='purchase-requests'){assert.ok(body.notes.startsWith(runPrefix));for(const line of body.lines)await itemProof(line.item_id);return;}
 if(path==='purchase-requests/decisions'){scope.require('request_line',body.line_id);const row=await one('select r.notes,l.item_id from piko_private.purchase_request_lines l join piko_private.purchase_requests r on r.id=l.request_id where l.id=$1',[body.line_id]);assert.ok(row.notes.startsWith(runPrefix));await itemProof(row.item_id);return;}
 if(path==='purchases'){scope.require('request',body.request_id);assert.ok((await one('select notes from piko_private.purchase_requests where id=$1',[body.request_id])).notes.startsWith(runPrefix));for(const line of body.lines){scope.require('request_line',line.request_line_id);const row=await one('select request_id,item_id from piko_private.purchase_request_lines where id=$1',[line.request_line_id]);assert.equal(row.request_id,body.request_id);await itemProof(row.item_id);}return;}
 if(path==='purchases/receivings'){scope.require('purchase',body.purchase_id);for(const line of body.lines){scope.require('purchase_line',line.purchase_line_id);const row=await one('select purchase_id,item_id from piko_private.purchase_lines where id=$1',[line.purchase_line_id]);assert.equal(row.purchase_id,body.purchase_id);await itemProof(row.item_id);}return;}
 if(path==='valuation/corrections'){scope.require('movement',body.movement_id);await itemProof((await one('select item_id from piko_private.inventory_movements where id=$1',[body.movement_id])).item_id);return;}
 if(path==='stock-counts'){for(const id of body.item_ids)await itemProof(id);return;}
 if(['stock-counts/lines','stock-counts/submit','stock-counts/approve','stock-counts/post'].includes(path)){scope.require('count',body.count_id);const lines=(await db.query('select item_id from piko_private.stock_count_lines where count_id=$1',[body.count_id])).rows;assert.ok(lines.length);for(const line of lines)await itemProof(line.item_id);if(body.item_id)await itemProof(body.item_id);for(const cost of body.costs??[])await itemProof(cost.item_id);return;}
 if(/^management\/users\/[0-9a-f-]{36}$/.test(path)){const id=path.split('/')[2];scope.require('account',id);assert.ok((await one('select display_name from piko_private.app_users where user_id=$1',[id])).display_name.startsWith(runPrefix));return;}
 throw Error('Mutation outside TEST allowlist: '+path);
}
async function api(actor,path,method='GET',body,key=randomUUID(),expected=200){
 if(method!=='GET')await mutationProof(actor,path,body);
 const response=await fetch(origin+'/api/v1/'+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Origin:origin,'Content-Type':'application/json',Cookie:[...actor.cookies??[]].map(([k,v])=>k+'='+v).join('; '),'Idempotency-Key':key},...(method==='GET'?{}:{body:JSON.stringify(body??{})})});
 if(!actor.cookies)actor.cookies=new Map();
 for(const header of response.headers.getSetCookie()){const pair=header.split(';')[0],at=pair.indexOf('=');actor.cookies.set(pair.slice(0,at),pair.slice(at+1));}
 const json=await response.json();await protectedUnchanged();
 if(Array.isArray(expected)){assert.ok(expected.includes(response.status),`${path}: unexpected ${response.status}`);return {status:response.status,data:json.data??json.error};}
 assert.equal(response.status,expected,`${path}: ${response.status} ${json.error?.code??''}`);return json.data??json.error;
}
async function check(name,work){if(state.checks.some(x=>x.name===name&&x.status==='PASS')){console.log('REUSED '+name);return;}state.phase=name;await save();await work();await protectedUnchanged();state.checks.push({name,status:'PASS'});await save();console.log('PASS '+name);}
const decimal=v=>String(v).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
async function balance(item,qty,value){await itemProof(item.id);const row=await one('select qty_base::text qty,inventory_value::text value,valuation_revision from piko_private.stock_balances where item_id=$1',[item.id]);assert.equal(decimal(row.qty),qty);assert.equal(row.value===null?null:decimal(row.value),value);return row;}
async function requestLines(request){scope.require('request',request.requestId);const rows=(await db.query('select l.*,i.name from piko_private.purchase_request_lines l join piko_private.items i on i.id=l.item_id where request_id=$1',[request.requestId])).rows;for(const row of rows){await itemProof(row.item_id);register('request_line',row.id,row.name);}return rows;}
async function makeRequest(actor,items){const value=await api(actor,'purchase-requests','POST',{lines:items.map(i=>({item_id:i.id,quantity:i.qty??'10',expected_unit:i.base_unit})),notes:runPrefix});const row=await one('select notes from piko_private.purchase_requests where id=$1',[value.requestId]);register('request',value.requestId,row.notes);return value;}
async function purchaseLines(purchase){const rows=(await db.query('select l.*,i.name from piko_private.purchase_lines l join piko_private.items i on i.id=l.item_id where purchase_id=$1',[purchase.purchaseId])).rows;for(const row of rows){await itemProof(row.item_id);register('purchase_line',row.id,row.name);}return rows;}
async function registerPurchase(purchase,request){assert.equal((await one('select request_id from piko_private.purchases where id=$1',[purchase.purchaseId])).request_id,request.requestId);register('purchase',purchase.purchaseId,runPrefix);}
async function movementIds(item){const rows=(await db.query('select id,item_id from piko_private.inventory_movements where item_id=$1',[item.id])).rows;for(const row of rows){await itemProof(row.item_id);register('movement',row.id,item.name);}return rows.map(r=>r.id);}
async function sqlDenied(actor,path,fn,payload,expected){
 await mutationProof(actor,path,payload);assert.ok(['piko_count_update','piko_post_receiving'].includes(fn));const client=new pg.Client(validateTarget(process.env));
 try{await client.connect();await client.query('begin');await client.query("select set_config('request.jwt.claim.sub',$1,true)",[actor.id]);await client.query('set local role authenticated');await assert.rejects(client.query(`select public.${fn}($1,$2)`,[randomUUID(),payload]),expected);}
 finally{await client.query('rollback');await client.end();}await protectedUnchanged();
}

try{
 await mkdir(directory,{recursive:true,mode:0o700});await db.connect();await db.query("set timezone='UTC'");
 state.protectedAccountRevisions??=(await db.query('select user_id,revision::text from piko_private.app_users order by user_id')).rows;
 await protectedUnchanged();
 assert.equal((await one('select count(*)::int n from piko_migrations.versions',[])).n,25);
 assert.equal((await fetch(origin+'/login')).status,200);await save();
 if(resumed){
  state.priorFailures=[...(state.priorFailures??[]),state.failure];delete state.failure;
  for(const actor of Object.values(state.actors)){const row=await one('select u.display_name,a.raw_app_meta_data from piko_private.app_users u join auth.users a on a.id=u.user_id where u.user_id=$1',[actor.id]);assert.equal(row.raw_app_meta_data.piko_test_run,runPrefix);register('account',actor.id,row.display_name);actor.cookies=new Map();await api(actor,'auth/login','POST',{email:actor.email,password:actor.password});}
  for(const item of state.items){const row=await one('select name,category_id from piko_private.items where id=$1',[item.id]);register('item',item.id,row.name);register('category',row.category_id,(await one('select name from piko_private.categories where id=$1',[row.category_id])).name);}
 }
 await check('fresh TEST actors and authenticated sessions',async()=>{
  for(const role of['management','barista','purchaser','spare']){
   const name=runPrefix+role,email=(runPrefix+role).toLowerCase()+'@example.test',password=randomBytes(24).toString('hex');
   assert.equal((await one('select count(*)::int n from auth.users where lower(email)=$1',[email])).n,0);
   state.actors[role]={name,email,password,role:role==='spare'?'barista':role};await save();
   const response=await fetch(`https://${PROJECT_REF}.supabase.co/auth/v1/admin/users`,{method:'POST',signal:AbortSignal.timeout(15000),headers:{apikey:process.env.SUPABASE_SECRET_KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password,email_confirm:true,app_metadata:{piko_test_run:runPrefix,purpose:'TEST_ACCEPTANCE'}})});
   assert.ok([200,201].includes(response.status),'TEST Auth create failed');const user=await response.json();await protectedUnchanged();
   const actual=await one('select id,email,raw_app_meta_data from auth.users where id=$1',[user.id]);assert.equal(actual.email,email);assert.equal(actual.raw_app_meta_data.piko_test_run,runPrefix);register('account',user.id,actual.raw_app_meta_data.piko_test_run);
   const actor=state.actors[role];actor.id=user.id;await save();scope.require('account',actor.id);
   // Only newly created, read-confirmed TEST Auth UUIDs can enter this fixture bootstrap.
   await db.query('begin');try{scope.require('account',actor.id);await db.query("insert into piko_private.app_users(user_id,role,display_name,is_active,provisioning_state) values($1,$2,$3,true,'ready')",[actor.id,actor.role,actor.name]);await db.query("insert into piko_private.audit_events(actor_id,action,entity_id,metadata) values($1,'TEST_ACTOR_PROVISIONED',$1,$2)",[actor.id,{testRun:runPrefix}]);await db.query('commit');}catch(e){await db.query('rollback');throw e;}
   await protectedUnchanged();await api(actor,'auth/login','POST',{email,password});const me=await api(actor,'auth/me');assert.equal(me.role,actor.role);assert.equal(me.display_name,name);
  }
 });
 const{management:m,barista:b,purchaser:p,spare}=state.actors;let request,lines,purchase,orderLines,firstReceipt,unknownMovement,count;
 await check('TEST master data and one-time known/unknown opening',async()=>{
  const category=await api(m,'categories','POST',{name:runPrefix+'category',is_active:true});register('category',category,(await one('select name from piko_private.categories where id=$1',[category])).name);
  for(const[name,unit]of[['A','pcs'],['B','pcs'],['C','g']]){
   const id=await api(m,'items','POST',{category_id:category,name:runPrefix+name,sku:runPrefix+name,base_unit:unit,minimum_qty:'2',is_active:true});const row=await one('select id,name,sku,base_unit from piko_private.items where id=$1',[id]);register('item',id,row.name);state.items.push(row);await save();
   const key=randomUUID(),payload={item_id:id,quantity:'0',expected_unit:unit,actual_unit_cost:name==='A'?'1000':null,cost_evidence:name==='A'?runPrefix+'opening':null};const result=await api(m,'inventory/opening-balances','POST',payload,key);assert.deepEqual(await api(m,'inventory/opening-balances','POST',payload,key),result);
   await balance(row,'0',name==='A'?'0':null);
  }
 });
 const[A,B,C]=state.items;
 await check('cross-role multi-item pending request and mixed decisions',async()=>{
  request=await makeRequest(b,[A,B]);lines=await requestLines(request);const seen=await api(p,'purchase-requests/'+request.requestId);assert.equal(seen.rows[0].status,'pending');
  for(const line of lines)await api(p,'purchase-requests/decisions','POST',{line_id:line.id,revision:Number(line.revision),decision:line.item_id===A.id?'buy':'not_bought',reason:line.item_id===A.id?null:runPrefix+'not available'});
  assert.equal((await api(b,'purchase-requests/'+request.requestId)).rows[0].lines.find(x=>x.item_id===B.id).decision,'not_bought');
 });
 await check('eligible purchase and rejected-line authorization',async()=>{
  const rejected=lines.find(x=>x.item_id===B.id);await api(p,'purchases','POST',{request_id:request.requestId,supplier:runPrefix,reference_no:null,notes:runPrefix,lines:[{request_line_id:rejected.id,quantity:'10',expected_unit:'pcs',unit_price:'1000'}]},randomUUID(),422);
  purchase=await api(p,'purchases','POST',{request_id:request.requestId,supplier:runPrefix,reference_no:null,notes:runPrefix,lines:[{request_line_id:lines.find(x=>x.item_id===A.id).id,quantity:'10',expected_unit:'pcs',unit_price:'1000'}]});await registerPurchase(purchase,request);orderLines=await purchaseLines(purchase);assert.equal(orderLines.length,1);
 });
 await check('partial receipt, stale rejection and duplicate receipt key',async()=>{
  const line=orderLines[0],payload={purchase_id:purchase.purchaseId,lines:[{purchase_line_id:line.id,revision:1,quantity:'4',expected_unit:'pcs'}],over_receive_reason:null};
  await api(b,'purchases/receivings','POST',payload,randomUUID(),403);await api(p,'purchases/receivings','POST',{...payload,lines:[{...payload.lines[0],revision:99}]},randomUUID(),409);await balance(A,'0','0');
  const key=randomUUID();firstReceipt=await api(p,'purchases/receivings','POST',payload,key);assert.deepEqual(await api(p,'purchases/receivings','POST',payload,key),firstReceipt);await balance(A,'4','4000');
  assert.equal((await api(p,'purchases/'+purchase.purchaseId)).rows[0].status,'partially_received');
  await api(p,'purchases/receivings','POST',{...payload,lines:[{...payload.lines[0],revision:2,quantity:'6'}]});await balance(A,'10','10000');assert.equal((await api(p,'purchases/'+purchase.purchaseId)).rows[0].status,'received');
  await sqlDenied(b,'purchases/receivings','piko_post_receiving',payload,{code:'42501'});
 });
 const usage=(item,quantity,kind='NON_SALE_USAGE')=>({item_id:item.id,quantity,expected_unit:item.base_unit,kind,reason:kind==='WASTE'?'OTHER':'ROUTINE',note:kind==='WASTE'?runPrefix+'waste':null,source:null,reference:null,window_start:null,window_end:null});
 await check('manual usage, waste, unit validation and overdraft rejection',async()=>{
  await api(p,'inventory/usages','POST',usage(A,'1'),randomUUID(),403);await api(b,'inventory/usages','POST',usage(A,'1.5'),randomUUID(),422);await api(b,'inventory/usages','POST',usage(A,'11'),randomUUID(),422);await balance(A,'10','10000');
  await api(b,'inventory/usages','POST',usage(A,'2'));await balance(A,'8','8000');await api(b,'inventory/usages','POST',usage(A,'1','WASTE'));await balance(A,'7','7000');
 });
 await check('concurrent deductions cannot overdraw; concurrent retry posts once',async()=>{
  const result=await Promise.all([api(b,'inventory/usages','POST',usage(A,'4'),randomUUID(),[200,422]),api(b,'inventory/usages','POST',usage(A,'4'),randomUUID(),[200,422])]);
  assert.deepEqual(result.map(x=>x.status).sort(),[200,422]);assert.equal(result.find(x=>x.status===422).data.code,'INVALID_INPUT');await balance(A,'3','3000');
  const key=randomUUID(),payload=usage(A,'1');const repeated=await Promise.all([api(b,'inventory/usages','POST',payload,key),api(b,'inventory/usages','POST',payload,key)]);assert.deepEqual(repeated[0],repeated[1]);await balance(A,'2','2000');
 });
 await check('unknown-cost physical outflow and append-only cost reconciliation',async()=>{
  const r=await makeRequest(b,[{...C,qty:'2'}]),l=(await requestLines(r))[0];await api(p,'purchase-requests/decisions','POST',{line_id:l.id,revision:1,decision:'buy',reason:null});
  const order=await api(p,'purchases','POST',{request_id:r.requestId,supplier:runPrefix,reference_no:null,notes:runPrefix,lines:[{request_line_id:l.id,quantity:'2',expected_unit:'g',unit_price:null}]});await registerPurchase(order,r);const line=(await purchaseLines(order))[0];
  await api(p,'purchases/receivings','POST',{purchase_id:order.purchaseId,lines:[{purchase_line_id:line.id,revision:1,quantity:'2',expected_unit:'g'}],over_receive_reason:null});await balance(C,'2',null);await api(b,'inventory/usages','POST',usage(C,'0.5'));const before=await balance(C,'1.5',null);
  await movementIds(C);unknownMovement=(await one("select id from piko_private.inventory_movements where item_id=$1 and movement_type='RECEIVING'",[C.id])).id;
  const physical=await db.query('select md5(to_jsonb(t)::text) h from piko_private.inventory_movements t where item_id=$1 order by id',[C.id]);
  await api(m,'valuation/corrections','POST',{movement_id:unknownMovement,revision:Number(before.valuation_revision),new_unit_cost:'12.5',reason:runPrefix+'supplier evidence'});await balance(C,'1.5','18.75');assert.deepEqual((await db.query('select md5(to_jsonb(t)::text) h from piko_private.inventory_movements t where item_id=$1 order by id',[C.id])).rows,physical.rows);
 });
 await check('stock count snapshots, stale revision rejection, approval and atomic posting',async()=>{
  if(resumed){const candidates=(await db.query('select c.id from piko_private.stock_counts c where c.created_by=$1 and exists(select 1 from piko_private.stock_count_lines l where l.count_id=c.id) and not exists(select 1 from piko_private.stock_count_lines l where l.count_id=c.id and not(l.item_id=any($2::uuid[])))',[b.id,[A.id,C.id]])).rows;assert.equal(candidates.length,1,'Ambiguous TEST count resume');count={id:candidates[0].id};}
  else count=await api(b,'stock-counts','POST',{item_ids:[A.id,C.id]});
  const ids=(await db.query('select item_id from piko_private.stock_count_lines where count_id=$1',[count.id])).rows;assert.deepEqual(ids.map(x=>x.item_id).sort(),[A.id,C.id].sort());register('count',count.id,runPrefix);
  // Create RPC returns id/status/lines; the detail read supplies the current revision.
  count=await api(b,'stock-counts/'+count.id);state.countId=count.id;await save();
  await sqlDenied(b,'stock-counts/lines','piko_count_update',{count_id:count.id,revision:null,item_id:A.id,physical_qty:'5'},/INVALID_COUNT/);
  await api(b,'stock-counts/lines','POST',{count_id:count.id,revision:null,item_id:A.id,physical_qty:'5'},randomUUID(),422);
  let updated=await api(b,'stock-counts/lines','POST',{count_id:count.id,revision:count.revision,item_id:A.id,physical_qty:'5'});updated=await api(b,'stock-counts/lines','POST',{count_id:count.id,revision:updated.revision,item_id:C.id,physical_qty:'1'});
  await api(b,'stock-counts/submit','POST',{count_id:count.id,revision:1},randomUUID(),409);const submitted=await api(b,'stock-counts/submit','POST',{count_id:count.id,revision:updated.revision});
  await api(b,'stock-counts/approve','POST',{count_id:count.id,revision:submitted.revision,costs:[{item_id:A.id,unit_cost:'1000'}]},randomUUID(),403);
  const approved=await api(m,'stock-counts/approve','POST',{count_id:count.id,revision:submitted.revision,costs:[{item_id:A.id,unit_cost:'1000'}]});const key=randomUUID(),payload={count_id:count.id,revision:approved.revision};const posted=await api(m,'stock-counts/post','POST',payload,key);assert.equal(posted.status,'posted');assert.deepEqual(await api(m,'stock-counts/post','POST',payload,key),posted);await balance(A,'5','5000');await balance(C,'1','12.5');
 });
 await check('TEST account permissions, revision, audited change and canonical retry',async()=>{
  const payload={role:'purchaser',is_active:true,revision:1,reason:runPrefix+'role update'},path='management/users/'+spare.id;
  await api(b,path,'PATCH',payload,randomUUID(),403);const key=randomUUID();const changed=await api(m,path,'PATCH',payload,key);assert.equal(changed.revision,2);assert.deepEqual(await api(m,path,'PATCH',payload,key),changed);await api(m,path,'PATCH',payload,randomUUID(),409);
  assert.equal((await one("select count(*)::int n from piko_private.audit_events where entity_id=$1 and action='USER_UPDATED'",[spare.id])).n,1);await api(b,'management/users','GET',undefined,undefined,403);
 });
 await check('five reports, audit, history, barcode, role-safe payload and reconciliation',async()=>{
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Makassar',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  for(const report of['stock','purchases','consumption','waste','variance','audit']){const result=await api(m,`management/reports?report=${report}&start=${today}&end=${today}&limit=100`);assert.ok(Array.isArray(result.rows));if(report==='stock'){assert.equal(result.rows.find(x=>x.item_id===A.id).value,'5000');assert.equal(result.rows.find(x=>x.item_id===C.id).value,'12.5');}if(report==='waste')assert.equal(result.rows.find(x=>x.item_id===A.id).value,'1000');}
  await api(p,`management/reports?report=stock&start=${today}&end=${today}`,'GET',undefined,undefined,403);
  const history=await api(b,'inventory/movements?item_id='+A.id);assert.ok(history.rows.length>=8);const scan=await api(p,'inventory/scan?code='+A.id);assert.equal(scan.id??scan.item?.id,A.id);
  const operational=(await api(b,'inventory/balances')).find(x=>x.id===A.id);assert.equal(Object.hasOwn(operational,'inventory_value'),false);assert.equal(Object.hasOwn(operational,'reference_price_idr'),false);
  for(const item of[A,B,C]){const row=await one('select qty_base::text qty from piko_private.stock_balances where item_id=$1',[item.id]);const sum=await one('select sum(delta_base_qty)::text qty from piko_private.inventory_movements where item_id=$1',[item.id]);assert.equal(row.qty,sum.qty);}
 });
 await check('database table/RPC authorization independently rejects direct role access',async()=>{
  for(const actor of[b,p]){await actorProof(actor);const client=new pg.Client(validateTarget(process.env));try{await client.connect();await client.query('begin');await client.query("select set_config('request.jwt.claim.sub',$1,true)",[actor.id]);await client.query('set local role authenticated');await assert.rejects(client.query('select * from piko_private.stock_balances limit 1'),{code:'42501'});await client.query('rollback');await client.query('begin');await client.query("select set_config('request.jwt.claim.sub',$1,true)",[actor.id]);await client.query('set local role authenticated');await assert.rejects(client.query("select public.piko_management_reports('stock',current_date,current_date,0,1,null,null)"),{code:'42501'});}finally{await client.query('rollback');await client.end();}}
 });
 state.phase='API_SQL_PASS';for(const actor of Object.values(state.actors)){delete actor.cookies;}await save();console.log('State saved for scoped browser acceptance (credentials withheld).');
}catch(error){state.failure={phase:state.phase,code:error.code??error.name,message:error instanceof assert.AssertionError?error.message:'Acceptance operation failed; details withheld'};try{await protectedUnchanged();state.failure.protected_records_unchanged=true;}catch{state.failure.protected_records_unchanged=false;}await save().catch(()=>{});console.error('STOP '+state.phase+': '+(error.code??error.name));process.exitCode=1;}finally{await db.end();}
