import {readFile,stat,writeFile} from 'node:fs/promises';
import {Client} from 'pg';
import {test,expect} from '@playwright/test';
import {browserTestOrigin,resolveProjectRef,validateTarget} from '../../scripts/cloud-target.mjs';
import {TestScope} from '../helpers/scoped-acceptance.mjs';

test.use({trace:'off',screenshot:'off',video:'off',actionTimeout:15000});
test('real TEST usage and waste persist through Management count approval',async({browser})=>{
 test.setTimeout(240000);
 const PROJECT_REF=resolveProjectRef(process.env);
 expect(process.env.PIKO_APPROVED_SYNTHETIC_WRITE).toBe(PROJECT_REF);
 const file=process.env.PIKO_ACCEPTANCE_STATE;expect(file).toBeTruthy();expect((await stat(file)).mode&0o077).toBe(0);
 const state=JSON.parse(await readFile(file,'utf8')),origin=browserTestOrigin(process.env),scope=new TestScope(state.runPrefix);
 const target=state.stressItems.find(x=>x.name===state.runPrefix+'WAC');expect(target?.unit).toBe('pcs');
 const baseline=JSON.parse(await readFile(new URL('../../.backups/2026-11-20T16-37-10-303Z/protected-baseline.json',import.meta.url),'utf8'));
 const db=new Client(validateTarget(process.env)),contexts=[];let countId;
 const rows=async(sql,args=[]) => (await db.query(sql,args)).rows;
 async function guard(){
  expect(await rows('select user_id,revision::text from piko_private.app_users where user_id=any($1::uuid[]) order by user_id',[state.protectedAccountRevisions.map(x=>x.user_id)])).toEqual(state.protectedAccountRevisions);
  const parts=Object.keys(baseline).map(table=>{expect(table).toMatch(/^[a-z_]+$/);return `select '${table}' name,coalesce(array_agg(md5((${table==='app_users'?"to_jsonb(t)-'revision'":'to_jsonb(t)'})::text)),'{}') hashes from ${table==='auth_users'?'auth.users':`piko_private."${table}"`} t`;});
  for(const row of await rows(parts.join(' union all '))){const hashes=[...row.hashes];for(const hash of baseline[row.name]){const index=hashes.indexOf(hash);expect(index).toBeGreaterThanOrEqual(0);hashes.splice(index,1);}}
  const [item]=await rows('select id,name,base_unit from piko_private.items where id=$1',[target.id]);expect(item).toMatchObject({name:target.name,base_unit:'pcs'});expect(item.name.startsWith(state.runPrefix)).toBe(true);scope.register('item',item.id,{runPrefix:state.runPrefix,marker:item.name,readConfirmed:true});scope.require('item',target.id);
  for(const role of ['barista','management']){const actor=state.actors[role];const [row]=await rows('select u.display_name,u.role,u.is_active,a.raw_app_meta_data from piko_private.app_users u join auth.users a on a.id=u.user_id where u.user_id=$1',[actor.id]);expect(row.role).toBe(role);expect(row.is_active).toBe(true);expect(row.raw_app_meta_data.piko_test_run).toBe(state.runPrefix);scope.register('account',actor.id,{runPrefix:state.runPrefix,marker:row.display_name,readConfirmed:true});scope.require('account',actor.id);}
  if(countId){const lines=await rows('select c.created_by,l.item_id from piko_private.stock_counts c join piko_private.stock_count_lines l on l.count_id=c.id where c.id=$1',[countId]);expect(lines).toEqual([{created_by:state.actors.barista.id,item_id:target.id}]);scope.register('count',countId,{runPrefix:state.runPrefix,marker:target.name,readConfirmed:true});scope.require('count',countId);}
 }
 async function click(page,name,path){await guard();const response=page.waitForResponse(r=>r.url().endsWith('/api/v1/'+path)&&r.request().method()==='POST');await page.getByRole('button',{name,exact:true}).click();expect((await response).status()).toBe(200);await guard();}
 async function balance(q,value){expect((await rows('select trim_scale(qty_base)::text q,trim_scale(inventory_value)::text value from piko_private.stock_balances where item_id=$1',[scope.require('item',target.id)]))[0]).toEqual({q,value});}
 try{
  await db.connect();await db.query('begin read only');await guard();
  const pages={};for(const role of ['barista','management']){const context=await browser.newContext({baseURL:origin,viewport:role==='barista'?{width:390,height:844}:{width:1440,height:900}});contexts.push(context);await guard();expect((await context.request.post('/api/v1/auth/login',{headers:{Origin:origin},data:{email:state.actors[role].email,password:state.actors[role].password}})).status()).toBe(200);pages[role]=await context.newPage();}
  for(const kind of ['NON_SALE_USAGE','WASTE']){
   const note=state.runPrefix+'browser-'+kind,persisted=await rows('select item_id,qty::text,kind,posted_by from piko_private.manual_usages where note=$1',[note]);
   expect(persisted.length).toBeLessThanOrEqual(1);
   if(persisted.length){expect(persisted[0]).toMatchObject({item_id:target.id,kind,posted_by:state.actors.barista.id});expect(persisted[0].qty).toMatch(/^1(?:\.0+)?$/);continue;}
   await pages.barista.goto('/usage');await pages.barista.getByRole('combobox',{name:'Barang · Wajib',exact:true}).selectOption(target.id);await pages.barista.getByRole('combobox',{name:'Catat sebagai',exact:true}).selectOption(kind);
   await pages.barista.getByRole('combobox',{name:'Alasan · Wajib',exact:true}).selectOption(kind==='WASTE'?'OTHER':'ROUTINE');await pages.barista.getByLabel('Jumlah pemakaian · Wajib').fill('1');await pages.barista.getByLabel(kind==='WASTE'?'Catatan · Wajib':'Catatan · Opsional').fill(note);
   await pages.barista.getByRole('button',{name:'Tinjau pemakaian',exact:true}).click();await click(pages.barista,'Konfirmasi pemakaian','inventory/usages');await expect(pages.barista.getByRole('status').filter({hasText:'Pemakaian tersimpan'})).toBeVisible();
   const [posted]=await rows('select qty::text,kind,posted_by from piko_private.manual_usages where note=$1 and item_id=$2',[note,target.id]);expect(posted?.kind).toBe(kind);expect(posted?.posted_by).toBe(state.actors.barista.id);expect(posted?.qty).toMatch(/^1(?:\.0+)?$/);console.log('Persisted browser '+kind);
  }
  const existing=await rows('select c.id,c.status from piko_private.stock_counts c join piko_private.stock_count_lines l on l.count_id=c.id where l.item_id=$1 and c.created_by=$2',[target.id,state.actors.barista.id]);expect(existing.length).toBeLessThanOrEqual(1);
  await pages.barista.goto('/stock-counts');
  if(existing.length){countId=existing[0].id;await guard();}else{
   await balance('1','1600');await pages.barista.getByRole('checkbox',{name:new RegExp(target.name)}).check();await click(pages.barista,'Buat Draft (1)','stock-counts');
   const found=await rows('select c.id from piko_private.stock_counts c join piko_private.stock_count_lines l on l.count_id=c.id where l.item_id=$1 and c.created_by=$2',[target.id,state.actors.barista.id]);expect(found).toHaveLength(1);countId=found[0].id;await guard();
  }
  let [count]=await rows('select status from piko_private.stock_counts where id=$1',[countId]);
  if(count.status==='draft'){
   await pages.barista.goto(`/stock-counts?item=${target.id}&count=${countId}`);await pages.barista.getByRole('textbox',{name:`Hasil hitung fisik ${target.name}`,exact:true}).fill('2');await click(pages.barista,'Simpan hitungan','stock-counts/lines');await click(pages.barista,'Kirim untuk review','stock-counts/submit');
  }
  await pages.management.goto(`/stock-counts?item=${target.id}&count=${countId}`);
  [count]=await rows('select status from piko_private.stock_counts where id=$1',[countId]);
  if(count.status==='submitted'){await pages.management.getByRole('textbox',{name:`Unit cost disetujui ${target.name}`,exact:true}).fill('1600');await click(pages.management,'Setujui adjustment','stock-counts/approve');}
  [count]=await rows('select status from piko_private.stock_counts where id=$1',[countId]);if(count.status==='approved')await click(pages.management,'Posting adjustment','stock-counts/post');
  expect((await rows('select status from piko_private.stock_counts where id=$1',[countId]))[0].status).toBe('posted');await balance('2','3200');
  const [line]=await rows('select adjustment_movement_id from piko_private.stock_count_lines where count_id=$1 and item_id=$2',[countId,target.id]);expect(line.adjustment_movement_id).toBeTruthy();expect((await rows("select id from piko_private.audit_events where entity_id=$1 and action='COUNT_POSTED' and actor_id=$2",[countId,state.actors.management.id])).length).toBe(1);
  await pages.management.reload();await expect(pages.management.getByText('Terposting',{exact:true}).last()).toBeVisible();await pages.barista.reload();await guard();await balance('2','3200');
  await writeFile('playwright-report/cloud-acceptance/operations-browser-result.json',JSON.stringify({status:'PASS',runPrefix:state.runPrefix,item_id:target.id,count_id:countId,quantity:'2',value:'3200',protected_records_unchanged:true},null,2));
 }finally{await Promise.all(contexts.map(c=>c.close()));if(db._connected){await db.query('rollback');await db.end();}}
});
