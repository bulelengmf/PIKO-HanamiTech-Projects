import{test,expect}from'@playwright/test';
import AxeBuilder from'@axe-core/playwright';
const item1={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Susu UHT',sku:'T-SUSU',base_unit:'g',quantity:'4',is_active:true};
const item2={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'Gula',sku:'T-GULA',base_unit:'pcs',quantity:'2',is_active:true};
const reqId='cccccccc-cccc-4ccc-8ccc-cccccccccccc',lineId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
function response(route,status,data){return route.fulfill({status,contentType:'application/json',body:JSON.stringify({data})});}
async function addItemToCart(page, itemName, qty) {
 await page.getByLabel(`Quantity ${itemName}`).fill(qty);
}
test('Barista builds a multi-item request and retries the same journal after uncertain posting',async({page})=>{
 let writes=0;const keys=[],payloads=[];
 await page.setViewportSize({width:390,height:844});
 await page.route('**/api/v1/**',async route=>{const request=route.request(),url=new URL(request.url()),path=url.pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'11111111-1111-4111-8111-111111111111',role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='inventory/balances')return response(route,200,[item1,item2]);
  if(path==='purchase-requests'){
   if(request.method()==='GET')return response(route,200,{rows:[],total:0});
   writes++;keys.push(request.headers()['idempotency-key']);payloads.push(request.postDataJSON());
   return writes===1?response(route,503,{}):response(route,200,{requestId:reqId,revision:1,committedAt:'2026-11-17T08:00:00Z'});
  }
  if(path===`operations/request/${keys[0]}`)return response(route,200,{status:'unknown'});
  return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:{code:'NOT_FOUND',message:'Not found'}})});
 });
 await page.goto('/purchase-requests');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'/tmp/piko-p4-requests-mobile.png',fullPage:true});
 expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations).toEqual([]);
 await addItemToCart(page, 'Susu UHT', '1,25');
 await addItemToCart(page, 'Gula', '2');
 await page.getByLabel('Note (Optional)').fill('Shift pagi');
 await page.getByRole('button',{name:'Submit Request',exact:true}).click();await expect(page.getByRole('dialog',{name:'Review Purchase Request'})).toBeVisible();
 await page.getByRole('dialog').getByRole('button',{name:'Submit Request'}).click();await expect(page.getByText('Request needs confirmation')).toBeVisible();
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('piko:request:11111111-1111-4111-8111-111111111111')));
 expect(saved.payload.lines).toHaveLength(2);await page.reload();await page.getByRole('button',{name:'Check Status'}).click();
 await expect(page.getByRole('button',{name:'Retry Same Key'})).toBeVisible();await page.getByRole('button',{name:'Retry Same Key'}).click();
 await expect(page.getByText('Purchase request submitted.')).toBeVisible();expect(writes).toBe(2);expect(keys[0]).toBe(keys[1]);expect(payloads[0]).toEqual(payloads[1]);
 expect(await page.evaluate(()=>localStorage.getItem('piko:request:11111111-1111-4111-8111-111111111111'))).toBeNull();
});
test('Purchaser records an audited per-line not-bought reason through review',async({page})=>{
 let decisionPayload;
 await page.route('**/api/v1/**',async route=>{const request=route.request(),path=new URL(request.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'22222222-2222-4222-8222-222222222222',role:'purchaser',display_name:'Purchaser',is_active:true,provisioning_state:'ready'});
  if(path==='inventory/balances')return response(route,200,[item1]);
  if(path==='purchase-requests'&&request.method()==='GET')return response(route,200,{rows:[{id:reqId,notes:null,requested_by:'Barista',requested_at:'2026-11-17T08:00:00Z',revision:1,status:'pending',lines:[{id:lineId,item_id:item1.id,sku:item1.sku,name:item1.name,base_unit:'g',quantity:'1.25',decision:'pending',reason:null,revision:1,decided_by:null,decided_at:null}]}],total:1});
  if(path==='purchase-requests/decisions'){decisionPayload=request.postDataJSON();return response(route,200,{requestId:reqId,lineId,revision:2,committedAt:'2026-11-17T08:01:00Z'});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchase-requests');
 await page.getByRole('button',{name:'Tidak Dibeli',exact:true}).last().click();
 await page.getByLabel(`Alasan tidak membeli ${item1.name}`).fill('Stok pemasok kosong');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('button',{name:'Konfirmasi Tidak Dibeli'}).click();await expect(page.getByRole('dialog',{name:'Konfirmasi Keputusan Baris'})).toBeVisible();
 await page.getByRole('button',{name:'Konfirmasi',exact:true}).click();await expect(page.getByText('Keputusan line tersimpan dan tercatat.')).toBeVisible();
 expect(decisionPayload).toMatchObject({line_id:lineId,revision:1,decision:'not_bought',reason:'Stok pemasok kosong'});
});
test('committed request decision with failed refresh preserves success and locks stale actions',async({page})=>{
 let committed=false;const row={id:reqId,notes:null,requested_by:'Barista',requested_at:'2026-11-17T08:00:00Z',revision:1,status:'pending',lines:[{id:lineId,item_id:item1.id,sku:item1.sku,name:item1.name,base_unit:'g',quantity:'1.25',decision:'pending',reason:null,revision:1,decided_by:null,decided_at:null}]};
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'22222222-2222-4222-8222-222222222222',role:'purchaser',display_name:'Purchaser',is_active:true,provisioning_state:'ready'});
  if(path==='inventory/balances')return response(route,200,[item1]);
  if(path==='purchase-requests'&&req.method()==='GET')return committed?route.fulfill({status:503,contentType:'application/json',body:'{}'}):response(route,200,{rows:[row],total:1});
  if(path==='purchase-requests/decisions'){committed=true;return response(route,200,{requestId:reqId,lineId,revision:2,committedAt:'2026-11-17T08:01:00Z'});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchase-requests');await page.getByRole('button',{name:'Beli',exact:true}).click();await page.getByRole('button',{name:'Konfirmasi',exact:true}).click();
 await expect(page.getByText('Keputusan line tersimpan dan tercatat.')).toBeVisible();await expect(page.getByText('Keputusan tercatat, tetapi status terbaru belum tersedia. Muat ulang.')).toBeVisible();await expect(page.getByRole('button',{name:'Beli',exact:true})).toBeDisabled();
});

test('Expired request session returns to login',async({page})=>{
 await page.route('**/api/v1/**',route=>route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({error:{code:'UNAUTHENTICATED',message:'Sesi berakhir.'}})}));
 await page.goto('/purchase-requests');await expect(page).toHaveURL(/\/login$/);
});
test('review stays closed until every request line has a valid quantity',async({page})=>{
 let writes=0;
 await page.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'11111111-1111-4111-8111-111111111111',role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='inventory/balances')return response(route,200,[item1,item2]);
  if(path==='purchase-requests'&&req.method()==='GET')return response(route,200,{rows:[],total:0});
  if(req.method()!=='GET')writes++;
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchase-requests');
 await addItemToCart(page, 'Susu UHT', '1,5');
 await addItemToCart(page, 'Gula', '0');
 for(const bad of ['abc','-1','1.000']){
  await page.getByLabel('Quantity Gula').fill(bad);
  await page.getByRole('button',{name:'Submit Request',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Review Purchase Request'})).toHaveCount(0);
  expect(writes).toBe(0);
 }
 await page.getByLabel('Quantity Gula').fill('2');
 await page.getByRole('button',{name:'Submit Request',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Review Purchase Request'})).toContainText('2 pcs');
});
test('a fully received request is shown as completed',async({page})=>{
 await page.route('**/api/v1/**',route=>{const path=new URL(route.request().url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'11111111-1111-4111-8111-111111111111',role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='inventory/balances')return response(route,200,[item1]);
  if(path==='purchase-requests')return response(route,200,{rows:[{id:reqId,notes:null,requested_by:'Barista',requested_at:'2026-11-17T08:00:00Z',revision:2,status:'completed',lines:[{id:lineId,item_id:item1.id,sku:item1.sku,name:item1.name,base_unit:'g',quantity:'1.25',decision:'buy',reason:null,revision:2,decided_by:'Purchaser',decided_at:'2026-11-17T08:01:00Z'}]}],total:1});
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchase-requests');
 await expect(page.getByText('Completed',{exact:true})).toBeVisible();
 await expect(page.getByText('Partial',{exact:true})).toHaveCount(0);
});
test('request owner edits and cancels only pending lines through confirmation',async({page})=>{
 let row={id:reqId,notes:null,requested_by:'Barista',requested_at:'2026-11-17T08:00:00Z',revision:1,status:'pending',can_modify:true,lines:[{id:lineId,item_id:item1.id,sku:item1.sku,name:item1.name,base_unit:'g',quantity:'1.25',decision:'pending',reason:null,revision:1,decided_by:null,decided_at:null},{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',item_id:item2.id,sku:item2.sku,name:item2.name,base_unit:'pcs',quantity:'2',decision:'pending',reason:null,revision:1,decided_by:null,decided_at:null}]};
 const writes=[];
 await page.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'11111111-1111-4111-8111-111111111111',role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='inventory/balances')return response(route,200,[item1,item2]);
  if(path==='purchase-requests'&&req.method()==='GET')return response(route,200,{rows:[row],total:1});
  if(path==='purchase-requests/lines/edit'){writes.push({path,body:req.postDataJSON(),key:req.headers()['idempotency-key']});row={...row,revision:2,lines:row.lines.map(line=>line.id===lineId?{...line,quantity:'1.5',revision:2}:line)};return response(route,200,{requestId:reqId,lineId,revision:2,quantity:'1.5'});}
  if(path==='purchase-requests/lines/cancel'){writes.push({path,body:req.postDataJSON(),key:req.headers()['idempotency-key']});row={...row,revision:3,lines:row.lines.map(line=>line.id===lineId?{...line,decision:'cancelled',reason:'Salah jumlah',revision:3}:line)};return response(route,200,{requestId:reqId,lineId,revision:3,cancelled:true});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchase-requests');
 await page.getByRole('button',{name:'Edit',exact:true}).first().click();
 await page.getByLabel(/New quantity/).fill('1,5');
 await page.getByRole('button',{name:'Save Changes'}).click();
 await expect(page.getByText('Request quantity updated.')).toBeVisible();
 await page.getByRole('button',{name:'Cancel',exact:true}).first().click();
 await page.getByLabel(/Cancellation reason/).fill('Salah jumlah');
 await page.getByRole('button',{name:'Yes, Cancel Item'}).click();
 await expect(page.getByText('Cancelled',{exact:true})).toBeVisible();expect(writes.map(x=>x.path)).toEqual(['purchase-requests/lines/edit','purchase-requests/lines/cancel']);expect(writes[0].body).toEqual({line_id:lineId,revision:1,quantity:'1.5',expected_unit:'g'});expect(writes[1].body).toEqual({line_id:lineId,revision:2,reason:'Salah jumlah'});expect(writes.every(x=>/^[0-9a-f-]{36}$/.test(x.key))).toBe(true);
});

test('request owner may cancel the whole request only while every line is pending',async({page})=>{
 let cancelled=false,write;
 await page.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'11111111-1111-4111-8111-111111111111',role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='inventory/balances')return response(route,200,[item1]);
  if(path==='purchase-requests'&&req.method()==='GET')return response(route,200,{rows:[{id:reqId,notes:null,requested_by:'Barista',requested_at:'2026-11-17T08:00:00Z',revision:1,status:cancelled?'cancelled':'pending',can_modify:!cancelled,lines:[{id:lineId,item_id:item1.id,sku:item1.sku,name:item1.name,base_unit:'g',quantity:'1.25',decision:cancelled?'cancelled':'pending',reason:cancelled?'Tidak diperlukan':null,revision:cancelled?2:1,decided_by:cancelled?'Barista':null,decided_at:null}]}],total:1});
  if(path==='purchase-requests/cancel'){write=req.postDataJSON();cancelled=true;return response(route,200,{requestId:reqId,revision:2,cancelled:true});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchase-requests');
 await page.getByRole('button',{name:'Cancel all request'}).click();
 await page.getByLabel(/Cancellation reason/).fill('Tidak diperlukan');
 await page.getByRole('button',{name:'Yes, Cancel All'}).click();
 await expect(page.getByText('Request cancelled.')).toBeVisible();await expect(page.getByRole('button',{name:'Cancel all request'})).toHaveCount(0);expect(write).toEqual({request_id:reqId,revision:1,reason:'Tidak diperlukan'});
});

test('20-item request preview and page scroll work cleanly on 360px mobile without clipping',async({page})=>{
 const manyItems=Array.from({length:20},(_,i)=>({
  id:`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`,
  name:`Bahan Baku Panjang ${i+1} Arabica Blend`,
  sku:`SKU-${String(i+1).padStart(2,'0')}`,
  base_unit:'pcs',
  quantity:'5',
  minimum_qty:'10',
  is_active:true,
 }));
 await page.setViewportSize({width:360,height:640});
 await page.route('**/api/v1/**',route=>{
  const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'11111111-1111-4111-8111-111111111111',role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='inventory/balances')return response(route,200,manyItems);
  if(path==='purchase-requests'&&req.method()==='GET')return response(route,200,{rows:[],total:0});
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchase-requests');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const filterBtn=page.getByRole('button',{name:'Filter low and out of stock'});
 const box=await filterBtn.boundingBox();
 expect(box?.width).toBeLessThanOrEqual(40);
 expect(box?.height).toBeLessThanOrEqual(40);
 for(const item of manyItems){
  await page.getByLabel(`Quantity ${item.name}`).fill('1');
 }
 const mainScrollable=await page.locator('main#main').evaluate(el=>{el.scrollTop=120;return el.scrollHeight>el.clientHeight&&el.scrollTop>0&&getComputedStyle(el).scrollbarWidth==='none';});
 expect(mainScrollable).toBe(true);
 await page.getByRole('button',{name:'Submit Request',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Review Purchase Request'});
 await expect(dialog).toBeVisible();
 const list=dialog.getByRole('list',{name:'Selected request items'});
 const previewScrollable=await list.evaluate(el=>{el.scrollTop=120;return el.scrollHeight>el.clientHeight&&el.scrollTop>0;});
 expect(previewScrollable).toBe(true);
});

for (const width of [320, 360]) {
 test(`long item name truncates cleanly without pushing Cancelled badge outside parent card at ${width}px`, async ({ page }) => {
  const longName = 'Ceremonial Grade Matcha Uji Kyoto Single Cultivar Premium Reserve 500g';
  await page.setViewportSize({ width, height: 700 });
  await page.route('**/api/v1/**', (route) => {
   const req = route.request(), path = new URL(req.url()).pathname.replace('/api/v1/', '');
   if (path === 'auth/me') return response(route, 200, { user_id: '11111111-1111-4111-8111-111111111111', role: 'barista', display_name: 'Barista', is_active: true, provisioning_state: 'ready' });
   if (path === 'inventory/balances') return response(route, 200, [item1]);
   if (path === 'purchase-requests' && req.method() === 'GET') {
    return response(route, 200, {
     rows: [{
      id: reqId,
      notes: null,
      requested_by: 'Barista',
      requested_at: '2026-11-17T08:00:00Z',
      revision: 1,
      status: 'cancelled',
      lines: [{
       id: lineId,
       item_id: item1.id,
       sku: item1.sku,
       name: longName,
       base_unit: 'g',
       quantity: '250',
       decision: 'cancelled',
       reason: null,
       revision: 2,
       decided_by: 'Barista',
       decided_at: '2026-11-17T08:05:00Z',
      }],
     }],
     total: 1,
    });
   }
   return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/purchase-requests');
  const card = page.locator('[data-slot="card"]').filter({ hasText: longName }).first();
  await expect(card).toBeVisible();
  const badges = card.locator('[data-slot="badge"]');
  const count = await badges.count();
  expect(count).toBeGreaterThanOrEqual(2);
  const cardBox = await card.boundingBox();
  expect(cardBox).not.toBeNull();
  for (let i = 0; i < count; i++) {
   const badgeBox = await badges.nth(i).boundingBox();
   expect(badgeBox).not.toBeNull();
   expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 0.5);
  }
 });
}
