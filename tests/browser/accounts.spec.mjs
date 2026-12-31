import{test,expect}from'@playwright/test';
import AxeBuilder from'@axe-core/playwright';
const manager='11111111-1111-4111-8111-111111111111',employee='22222222-2222-4222-8222-222222222222';
const account={user_id:employee,display_name:'Staf sintetis',email:'staf@example.invalid',role:'barista',is_active:true,provisioning_state:'ready',identity_ready:true,revision:1};
const respond=(route,status,data)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify({data})});
test('Management reviews account access and retries an uncertain change with the same key',async({page})=>{
 let updated=account;const writes=[];
 await page.setViewportSize({width:390,height:844});
 await page.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return respond(route,200,{user_id:manager,display_name:'Management',role:'management',is_active:true,provisioning_state:'ready'});
  if(path==='management/users')return respond(route,200,[updated]);
  if(path===`management/users/${employee}`){writes.push({body:req.postDataJSON(),key:req.headers()['idempotency-key'],method:req.method()});if(writes.length===1)return route.fulfill({status:503,contentType:'application/json',body:'{}'});updated={...account,role:'purchaser',is_active:false,revision:2};return respond(route,200,{userId:employee,role:'purchaser',is_active:false,revision:2});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/management/users');await expect(page.getByRole('heading',{name:'Akun Staf'})).toBeVisible();
 expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations).toEqual([]);
 await page.getByLabel('Role Staf sintetis').selectOption('purchaser');await page.getByRole('switch',{name:'Akun aktif Staf sintetis'}).click();await page.getByLabel('Alasan perubahan Staf sintetis').fill('Perubahan tugas');
 await page.getByRole('button',{name:'Simpan'}).click();await expect(page.getByRole('dialog')).toContainText('Purchaser');await page.getByRole('button',{name:'Konfirmasi Perubahan'}).click();
 await expect(page.getByRole('heading',{name:'Perubahan perlu dipastikan'})).toBeVisible();await page.reload();await page.getByRole('button',{name:'Kirim ulang perubahan sama'}).click();
 await expect(page.getByText('Perubahan akun tersimpan dan diaudit.')).toBeVisible();expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);expect(writes[0]).toMatchObject({method:'PATCH',body:{role:'purchaser',is_active:false,revision:1,reason:'Perubahan tugas'}});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('Barista cannot load account data and unready identities cannot be activated',async({page})=>{
 let role='barista',lists=0;
 await page.route('**/api/v1/**',route=>{const path=new URL(route.request().url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return respond(route,200,{user_id:manager,display_name:'Staf',role,is_active:true,provisioning_state:'ready'});
  if(path==='management/users'){lists++;return respond(route,200,[{...account,provisioning_state:'pending',identity_ready:false,is_active:false}]);}
  if(path==='inventory/balances')return respond(route,200,[]);
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/management/users');await expect(page.getByRole('heading',{name:'Akses tidak diizinkan'})).toBeVisible();expect(lists).toBe(0);
 role='management';await page.goto('/management/users');await expect(page.getByRole('switch',{name:'Akun aktif Staf sintetis'})).toBeDisabled();await expect(page.getByRole('button',{name:'Simpan'})).toBeDisabled();
});

for(const [status,code] of [[422,'INVALID_INPUT'],[409,'REVISION_CONFLICT']])test(`A first ${status} rejection allows editing the account again`,async({page})=>{
 await page.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return respond(route,200,{user_id:manager,display_name:'Management',role:'management',is_active:true,provisioning_state:'ready'});
  if(path==='management/users')return respond(route,200,[account]);
  if(req.method()==='PATCH')return route.fulfill({status,contentType:'application/json',body:JSON.stringify({error:{code,message:'Perubahan ditolak.'}})});
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/management/users');await page.getByLabel('Role Staf sintetis').selectOption('purchaser');await page.getByLabel('Alasan perubahan Staf sintetis').fill('Perubahan tugas');await page.getByRole('button',{name:'Simpan'}).click();await page.getByRole('button',{name:'Konfirmasi Perubahan'}).click();
 await expect(page.getByText('Perubahan ditolak.',{exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Perubahan perlu dipastikan'})).toHaveCount(0);await expect(page.getByLabel('Role Staf sintetis')).toBeEnabled();
});

test('An uncertain account change stays blocked after a rejected retry',async({page})=>{
 let writes=0;
 await page.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return respond(route,200,{user_id:manager,display_name:'Management',role:'management',is_active:true,provisioning_state:'ready'});
  if(path==='management/users')return respond(route,200,[account]);
  if(req.method()==='PATCH'){writes++;return route.fulfill({status:writes===1?503:422,contentType:'application/json',body:JSON.stringify({error:{code:'INVALID_INPUT',message:'Perubahan ditolak.'}})});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/management/users');await page.getByLabel('Role Staf sintetis').selectOption('purchaser');await page.getByLabel('Alasan perubahan Staf sintetis').fill('Perubahan tugas');await page.getByRole('button',{name:'Simpan'}).click();await page.getByRole('button',{name:'Konfirmasi Perubahan'}).click();
 await expect(page.getByRole('heading',{name:'Perubahan perlu dipastikan'})).toBeVisible();await page.reload();await page.getByRole('button',{name:'Kirim ulang perubahan sama'}).click();
 await expect(page.getByText(/Perubahan ditolak\./)).toBeVisible();await expect(page.getByRole('heading',{name:'Perubahan perlu dipastikan'})).toBeVisible();await expect(page.getByLabel('Role Staf sintetis')).toBeDisabled();
});

test('A storage cleanup failure keeps account changes blocked after server success',async({page})=>{
 await page.addInitScript(()=>{const remove=Storage.prototype.removeItem;Storage.prototype.removeItem=function(key){if(key.startsWith('piko:accounts:'))throw new Error('Storage blocked');return remove.call(this,key);};});
 await page.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return respond(route,200,{user_id:manager,display_name:'Management',role:'management',is_active:true,provisioning_state:'ready'});
  if(path==='management/users')return respond(route,200,[account]);
  if(req.method()==='PATCH')return respond(route,200,{userId:employee,role:'purchaser',is_active:true,revision:2});
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/management/users');await page.getByLabel('Role Staf sintetis').selectOption('purchaser');await page.getByLabel('Alasan perubahan Staf sintetis').fill('Perubahan tugas');await page.getByRole('button',{name:'Simpan'}).click();await page.getByRole('button',{name:'Konfirmasi Perubahan'}).click();
 await expect(page.getByRole('heading',{name:'Perubahan perlu dipastikan'})).toBeVisible();await expect(page.getByLabel('Role Staf sintetis')).toBeDisabled();await expect(page.getByText('Perubahan akun tersimpan dan diaudit.')).toHaveCount(0);
 expect(await page.evaluate(id=>localStorage.getItem(`piko:accounts:${id}`),manager)).not.toBeNull();
});
test('committed account change with failed refresh locks stale permission controls',async({page})=>{
 let committed=false;
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return respond(route,200,{user_id:manager,display_name:'Management',role:'management',is_active:true,provisioning_state:'ready'});
  if(path==='management/users')return committed?route.fulfill({status:503,contentType:'application/json',body:'{}'}):respond(route,200,[account]);
  if(path===`management/users/${employee}`){committed=true;return respond(route,200,{userId:employee,role:'purchaser',is_active:false,revision:2});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/management/users');await page.getByLabel('Role Staf sintetis').selectOption('purchaser');await page.getByRole('switch',{name:'Akun aktif Staf sintetis'}).click();await page.getByLabel('Alasan perubahan Staf sintetis').fill('Perubahan tugas');await page.getByRole('button',{name:'Simpan'}).click();await page.getByRole('button',{name:'Konfirmasi Perubahan'}).click();
 await expect(page.getByText('Perubahan akun tersimpan dan diaudit. Sinkronisasi gagal; aksi dikunci. Muat ulang sebelum melanjutkan.')).toBeVisible();await expect(page.getByLabel('Role Staf sintetis')).toBeDisabled();
});
