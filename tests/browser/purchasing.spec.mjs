import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const userId='22222222-2222-4222-8222-222222222222', requestId='cccccccc-cccc-4ccc-8ccc-cccccccccccc', requestLineId='dddddddd-dddd-4ddd-8ddd-dddddddddddd', purchaseId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', purchaseLineId='ffffffff-ffff-4fff-8fff-ffffffffffff';
const requestData={id:requestId,notes:null,requested_by:'Barista',requested_at:'2026-11-17T08:00:00Z',status:'processing',lines:[{id:requestLineId,item_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Susu UHT',sku:'T-SUSU',base_unit:'g',quantity:'2',decision:'buy'}]};
function purchase(received='0', revision=1){return {id:purchaseId,supplier:'Pemasok',reference_no:null,notes:null,created_by:'Purchaser',created_at:'2026-11-17T08:00:00Z',revision,status:received==='0'?'processing':'partially_received',lines:[{id:purchaseLineId,request_line_id:requestLineId,item_id:requestData.lines[0].item_id,sku:'T-SUSU',name:'Susu UHT',base_unit:'g',ordered_qty:'1',received_qty:received,remaining_qty:received==='0'?'1':'0.5',unit_price:'1000.125',remaining_closed:false,revision,closed_reason:null}]};}
function response(route,status,data){return route.fulfill({status,contentType:'application/json',body:JSON.stringify({data})});}
test('Purchaser creates an order then posts partial receiving after review',async({page})=>{
 let order=null,posted=null,role='purchaser';
 await page.setViewportSize({width:390,height:844});
 await page.route('**/api/v1/**',async route=>{const request=route.request(),path=new URL(request.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:userId,role,display_name:role==='barista'?'Barista':'Purchaser',is_active:true,provisioning_state:'ready'});
  if(path==='purchase-requests')return response(route,200,{rows:[requestData],total:1});
  if(path==='purchases'&&request.method()==='GET'){const row=order&&role==='barista'?{...order,notes:undefined,lines:order.lines.map(line=>{const safe={...line};delete safe.unit_price;delete safe.received_costs;return safe;})}:order;return response(route,200,{rows:row?[row]:[],total:row?1:0});}
  if(path==='purchases'&&request.method()==='POST'){order={...purchase(),id:purchaseId,lines:[{...purchase().lines[0],ordered_qty:'1.25',remaining_qty:'1.25'}]};role='barista';return response(route,200,{purchaseId,revision:1,committedAt:'2026-11-17T08:01:00Z'});}
  if(path==='purchases/receivings'){posted={payload:request.postDataJSON(),key:request.headers()['idempotency-key']};order={...purchase('0.5',2),lines:[{...purchase('0.5',2).lines[0],ordered_qty:'1.25',remaining_qty:'0.75',receipts:[{quantity:'0.5',received_at:'2026-11-17T08:02:00Z',received_by:'Barista'}]}]};return response(route,200,{receivingId:'99999999-9999-4999-8999-999999999999',committedAt:'2026-11-17T08:02:00Z'});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchases');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations).toEqual([]);
 await page.getByLabel('Pilih Permintaan').selectOption(requestId);await page.getByRole('button',{name:'Tambahkan ke pesanan Susu UHT'}).click();await page.getByLabel('Jumlah pesanan Susu UHT').fill('1,25');await page.getByLabel('Harga Susu UHT').fill('1000,125');
 await page.getByRole('button',{name:'Buat PO'}).click();await expect(page.getByRole('dialog',{name:'Tinjau pesanan'})).toBeVisible();await page.getByRole('button',{name:'Konfirmasi & Posting'}).click();await expect(page.getByText('Pesanan tersimpan.')).toBeVisible();
 await page.getByRole('button',{name:'Receive Goods'}).click();
 await expect(page.getByText('Harga pesanan:')).toHaveCount(0);await expect(page.getByText(/Remaining: 1,25 g/)).toBeVisible();
 await page.getByLabel('Receive Susu UHT').fill('abc');await page.getByRole('button',{name:'Confirm Receipt'}).click();await expect(page.getByText('Pesanan tersimpan.')).toHaveCount(0);await expect(page.locator(`#receiving-${purchaseLineId}-error`)).toHaveText('Masukkan angka tanpa pemisah ribuan atau notasi ilmiah.');
 await page.getByLabel('Receive Susu UHT').fill('0,5');await page.getByRole('button',{name:'Confirm Receipt'}).click();await expect(page.getByRole('dialog',{name:'Review Receiving'})).toContainText('+0,5 g (sisa 0.75)');await page.getByRole('button',{name:'Confirm & Post'}).click();await expect(page.getByText('Receipt posted and recorded.')).toBeVisible();await expect(page.getByText(/0,75 g/)).toBeVisible();
 expect(posted.payload).toMatchObject({purchase_id:purchaseId,lines:[{purchase_line_id:purchaseLineId,revision:1,quantity:'0.5',expected_unit:'g'}],over_receive_reason:null});expect(posted.key).toMatch(/^[0-9a-f-]{36}$/);
});
test('Management reviews reason-bound over-receiving and remainder closure',async({page})=>{
 let receiving,closure;
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'11111111-1111-4111-8111-111111111111',role:'management',display_name:'Management',is_active:true,provisioning_state:'ready'});
  if(path==='purchase-requests')return response(route,200,{rows:[],total:0});
  if(path==='purchases'&&req.method()==='GET')return response(route,200,{rows:[purchase()],total:1});
  if(path==='valuation/recoveries')return response(route,200,{rows:[],total:0});
  if(path==='purchases/receivings'){receiving=req.postDataJSON();return response(route,200,{receivingId:'99999999-9999-4999-8999-999999999999'});}
  if(path==='purchases/remainders/close'){closure=req.postDataJSON();return response(route,200,{remainingClosed:true});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.setViewportSize({width:320,height:760});await page.goto('/purchases');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('tab',{name:/Perlu Diterima/}).click();
 await page.getByRole('button',{name:/Terima Barang/}).click();
 await page.getByLabel('Terima Susu UHT').fill('1.25');await page.getByLabel(/Alasan over-receiving/).fill('Jumlah diverifikasi Management');await page.getByRole('button',{name:'Tinjau Penerimaan'}).click();await expect(page.getByRole('dialog')).toContainText('Alasan Management: Jumlah diverifikasi Management');await page.getByRole('button',{name:'Konfirmasi & Posting'}).click();expect(receiving.over_receive_reason).toBe('Jumlah diverifikasi Management');
 await page.getByRole('tab',{name:/Daftar PO/}).click();
 await page.getByLabel('Alasan penutupan Susu UHT').fill('Pemasok mengonfirmasi sisa tidak tersedia');await page.getByRole('button',{name:'Tutup Sisa PO'}).click();await expect(page.getByRole('dialog',{name:'Tutup sisa pesanan'})).toBeVisible();await page.getByRole('button',{name:'Konfirmasi & Posting'}).click();expect(closure).toEqual({purchase_line_id:purchaseLineId,revision:1,reason:'Pemasok mengonfirmasi sisa tidak tersedia'});
});
test('Management verifies unknown receipt cost with audited reason and same-key retry journal',async({page})=>{
 let correction;
 await page.setViewportSize({width:390,height:844});
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'11111111-1111-4111-8111-111111111111',role:'management',display_name:'Management',is_active:true,provisioning_state:'ready'});
  if(path==='purchase-requests')return response(route,200,{rows:[],total:0});
  if(path==='purchases')return response(route,200,{rows:[],total:0});
  if(path==='valuation/recoveries')return response(route,200,{rows:[{movement_id:purchaseLineId,item_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sku:'T-SUSU',name:'Susu UHT',base_unit:'g',quantity:'1.25',posted_at:'2026-11-17T08:00:00Z',valuation_revision:3,cost_is_complete:false,supplier:'Pemasok',purchase_id:purchaseId}],total:1});
  if(path==='valuation/corrections'){correction={payload:req.postDataJSON(),key:req.headers()['idempotency-key']};return response(route,200,{movementId:purchaseLineId,generation:4,valuationRevision:4,costIsComplete:true});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchases');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations).toEqual([]);
 await page.getByLabel('Biaya terverifikasi Susu UHT').fill('1250,75');await page.getByLabel('Alasan biaya Susu UHT').fill('Faktur pemasok diverifikasi');await page.getByRole('button',{name:'Tinjau verifikasi'}).click();await expect(page.getByRole('dialog',{name:'Verifikasi biaya penerimaan'})).toContainText('1250.75');await page.getByRole('button',{name:'Konfirmasi & Posting'}).click();await expect(page.getByText('Biaya terverifikasi dan valuasi direkonsiliasi.')).toBeVisible();
 expect(correction.payload).toEqual({movement_id:purchaseLineId,revision:3,new_unit_cost:'1250.75',reason:'Faktur pemasok diverifikasi'});expect(correction.key).toMatch(/^[0-9a-f-]{36}$/);
});

test('Purchaser follows a pending request through decision and order creation',async({page})=>{
 let decided=false,order=null;
 const pending={...requestData,revision:1,status:'pending',lines:[{...requestData.lines[0],decision:'pending',reason:null,revision:1,decided_by:null,decided_at:null}]};
 await page.setViewportSize({width:390,height:844});
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:userId,role:'purchaser',display_name:'Purchaser',is_active:true,provisioning_state:'ready'});
  if(path==='inventory/balances')return response(route,200,[]);
  if(path==='purchase-requests')return response(route,200,{rows:[decided?{...pending,status:'processing',lines:[{...pending.lines[0],decision:'buy',revision:2}]}:pending],total:1});
  if(path==='purchase-requests/decisions'){expect(req.postDataJSON()).toMatchObject({line_id:requestLineId,revision:1,decision:'buy'});decided=true;return response(route,200,{requestId,lineId:requestLineId,revision:2});}
  if(path==='purchases'&&req.method()==='GET')return response(route,200,{rows:order?[order]:[],total:order?1:0});
  if(path==='purchases'&&req.method()==='POST'){order=purchase();return response(route,200,{purchaseId,revision:1});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchase-requests');
 await page.getByRole('button',{name:'Beli',exact:true}).click();await page.getByRole('button',{name:'Konfirmasi',exact:true}).click();
 await expect(page.getByText('Keputusan line tersimpan dan tercatat.')).toBeVisible();
 await page.getByRole('link',{name:'Lanjut ke Pembelian'}).click();
 await page.getByLabel('Pilih Permintaan').selectOption(requestId);await page.getByRole('button',{name:'Tambahkan ke pesanan Susu UHT'}).click();
 await page.getByRole('button',{name:'Buat PO'}).click();await page.getByRole('button',{name:'Konfirmasi & Posting'}).click();
 await expect(page.getByText('Pesanan tersimpan.')).toBeVisible();
 await expect(page.getByLabel('Pilih Permintaan')).toHaveCount(0);
});

test('verified receipt cost is shown separately from unknown order price',async({page})=>{
const row=purchase('1.500000');row.lines[0].ordered_qty='2.000000';row.lines[0].remaining_qty='0.500000';row.lines[0].unit_price=null;row.lines[0].received_costs=[{quantity:'1.500000',unit_cost:'1000.125',received_at:'2026-11-17T08:02:00Z'}];
await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
if(path==='auth/me')return response(route,200,{user_id:userId,role:'purchaser',display_name:'Purchaser',is_active:true,provisioning_state:'ready'});
if(path==='purchase-requests')return response(route,200,{rows:[],total:0});
if(path==='purchases')return response(route,200,{rows:[row],total:1});
return route.fulfill({status:404,contentType:'application/json',body:'{}'});
});
await page.goto('/purchases');await page.getByRole('button',{name:/PO #/}).click();await expect(page.getByText('Harga pesanan belum diketahui')).toBeVisible();await expect(page.getByText('T-SUSU · Diterima 1,5 g / 2 g · Sisa 0,5 g')).toBeVisible();await expect(page.getByText('Biaya penerimaan (1,5 g): Rp 1.000,125 / g')).toBeVisible();
});
test('Purchaser monitors receiving and costs without a receiving action',async({page})=>{
await page.route('**/api/v1/**',route=>{const path=new URL(route.request().url()).pathname.replace('/api/v1/','');
if(path==='auth/me')return response(route,200,{user_id:userId,role:'purchaser',display_name:'Purchaser',is_active:true,provisioning_state:'ready'});
if(path==='purchase-requests')return response(route,200,{rows:[],total:0});
if(path==='purchases')return response(route,200,{rows:[purchase()],total:1});
return route.fulfill({status:404,contentType:'application/json',body:'{}'});
});
await page.goto('/purchases');await expect(page.getByRole('button',{name:/PO #/})).toBeVisible();
await page.getByRole('button',{name:/PO #/}).click();
await expect(page.getByText('Harga pesanan: Rp 1.000,125 / g')).toBeVisible();
await expect(page.getByRole('button',{name:/Terima Barang/})).toHaveCount(0);
await expect(page.getByRole('button',{name:'Tinjau Penerimaan'})).toHaveCount(0);
});
test('committed receiving with failed revalidation leaves stale actions locked',async({page})=>{
let posted=false;
await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
if(path==='auth/me')return response(route,200,{user_id:userId,role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
if(path==='purchase-requests')return response(route,200,{rows:[],total:0});
if(path==='purchases'&&req.method()==='GET')return posted?route.fulfill({status:503,contentType:'application/json',body:'{}'}):response(route,200,{rows:[purchase()],total:1});
if(path==='purchases/receivings'){posted=true;return response(route,200,{receivingId:'99999999-9999-4999-8999-999999999999',committedAt:'2026-11-17T08:02:00Z'});}
return route.fulfill({status:404,contentType:'application/json',body:'{}'});
});
await page.goto('/purchases');await page.getByRole('button',{name:'Receive Goods'}).click();
await page.getByLabel('Receive Susu UHT').fill('1');await page.getByRole('button',{name:'Confirm Receipt'}).click();await page.getByRole('button',{name:'Confirm & Post'}).click();
await expect(page.getByText('Receipt posted and recorded.')).toBeVisible();await expect(page.getByText('Operation recorded, but data sync failed. Stock actions locked; refresh before continuing.')).toBeVisible();await expect(page.getByRole('button',{name:'Receive Goods'})).toBeDisabled();
});
test('slow receiving disables repeat submission until authoritative state returns',async({page})=>{
 let release,posts=0,order=purchase();const pending=new Promise(resolve=>{release=resolve;});
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
if(path==='auth/me')return response(route,200,{user_id:userId,role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='purchase-requests')return response(route,200,{rows:[],total:0});
  if(path==='purchases'&&req.method()==='GET')return response(route,200,{rows:[order],total:1});
  if(path==='purchases/receivings'){posts++;order=purchase('1',2);order.status='received';order.lines[0].ordered_qty='1';order.lines[0].remaining_qty='0';await pending;return response(route,200,{receivingId:'99999999-9999-4999-8999-999999999999',committedAt:'2026-11-17T08:02:00Z'});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 try{
  await page.goto('/purchases');await page.getByRole('button',{name:'Receive Goods'}).click();
  await page.getByLabel('Receive Susu UHT').fill('1');await page.getByRole('button',{name:'Confirm Receipt'}).click();
  const confirm=page.getByRole('button',{name:'Confirm & Post'});await confirm.click();await expect.poll(()=>posts).toBe(1);await expect(confirm).toBeDisabled();await confirm.evaluate(button=>button.click());expect(posts).toBe(1);
 }finally{release();}
 await expect(page.getByText('Receipt posted and recorded.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Receive Goods'})).toHaveCount(0);
});
test('Order eligibility includes later pages and excludes already ordered lines',async({page})=>{
 const otherLine={...requestData.lines[0],id:'99999999-9999-4999-8999-999999999999',name:'Gula',sku:'T-GULA'};
 const current={...requestData,lines:[...requestData.lines,otherLine]};
 const oldId='88888888-8888-4888-8888-888888888888';
 const pages={requests:[],purchases:[]};
 await page.route('**/api/v1/**',async route=>{const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api/v1/',''),offset=Number(url.searchParams.get('offset'));
  if(path==='auth/me')return response(route,200,{user_id:userId,role:'purchaser',display_name:'Purchaser',is_active:true,provisioning_state:'ready'});
  if(path==='purchase-requests'){pages.requests.push(offset);return response(route,200,offset===0?{rows:Array.from({length:100},(_,i)=>({...current,id:`new-${i}`,lines:[]})),total:101}:{rows:[current],total:101});}
  if(path==='purchases'){pages.purchases.push(offset);return response(route,200,offset===0?{rows:Array.from({length:100},(_,i)=>({...purchase(),id:`order-${i}`,lines:[]})),total:101}:{rows:[{...purchase(),id:oldId}],total:101});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchases');
 await page.getByLabel('Pilih Permintaan').selectOption(requestId);
 await expect(page.getByRole('button',{name:'Tambahkan ke pesanan Gula'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Tambahkan ke pesanan Susu UHT'})).toHaveCount(0);
 expect(pages.requests).toEqual([0,100]);expect(pages.purchases).toEqual([0,100]);
});

test('Receiving rejects a malformed entered line instead of posting only the valid subset',async({page})=>{
 const second={...purchase().lines[0],id:'99999999-9999-4999-8999-999999999999',name:'Gula',sku:'T-GULA'};
 let writes=0;
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:userId,role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='purchase-requests')return response(route,200,{rows:[],total:0});
  if(path==='purchases')return response(route,200,{rows:[{...purchase(),lines:[purchase().lines[0],second]}],total:1});
  if(path==='purchases/receivings'){writes++;return response(route,200,{receivingId:purchaseId});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchases');await page.getByRole('button',{name:'Receive Goods'}).click();
 await page.getByLabel('Receive Susu UHT').fill('0.5');await page.getByLabel('Receive Gula').fill('abc');
 await page.getByRole('button',{name:'Confirm Receipt'}).click();
 await expect(page.getByRole('dialog',{name:'Review Receiving'})).toHaveCount(0);
 const invalid=page.getByLabel('Receive Gula');
 await expect(invalid).toBeFocused();await expect(invalid).toHaveAttribute('aria-invalid','true');
 await expect(page.locator('#receiving-99999999-9999-4999-8999-999999999999-error')).toHaveText('Masukkan angka tanpa pemisah ribuan atau notasi ilmiah.');expect(writes).toBe(0);
});

test('Management receiving review compares 10 against 9 with exact quantities',async({page})=>{
 await page.route('**/api/v1/**',async route=>{const path=new URL(route.request().url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:userId,role:'management',display_name:'Management',is_active:true,provisioning_state:'ready'});
  if(path==='purchase-requests'||path==='valuation/recoveries')return response(route,200,{rows:[],total:0});
  if(path==='purchases')return response(route,200,{rows:[{...purchase(),lines:[{...purchase().lines[0],ordered_qty:'9',remaining_qty:'9'}]}],total:1});
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchases');
 await page.getByRole('tab',{name:/Perlu Diterima/}).click();
 await page.getByRole('button',{name:/Terima Barang/}).click();
 await page.getByLabel('Terima Susu UHT').fill('10');
 await expect(page.getByLabel(/Alasan over-receiving/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Tinjau Penerimaan'})).toBeDisabled();
 await page.getByLabel(/Alasan over-receiving/).fill('Jumlah fisik diverifikasi');await page.getByRole('button',{name:'Tinjau Penerimaan'}).click();
 await expect(page.getByRole('dialog')).toContainText('(sisa 0)');
});

test('Expired purchasing session returns to login',async({page})=>{
 await page.route('**/api/v1/**',route=>route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({error:{code:'UNAUTHENTICATED',message:'Sesi berakhir.'}})}));
 await page.goto('/purchases');await expect(page).toHaveURL(/\/login$/);
});

test('Barista over-receiving stays editable without a journal or API write',async({page})=>{
 let writes=0;
 await page.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:userId,role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='purchase-requests')return response(route,200,{rows:[],total:0});
  if(path==='purchases')return response(route,200,{rows:[purchase()],total:1});
  if(path==='purchases/receivings'){writes++;return response(route,200,{receivingId:purchaseId});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchases');await page.getByRole('button',{name:'Receive Goods'}).click();
 await page.getByLabel('Receive Susu UHT').fill('2');
 await expect(page.getByText(/Quantity exceeds remaining order/)).toBeVisible();await expect(page.getByRole('button',{name:'Confirm Receipt'})).toBeDisabled();
 expect(writes).toBe(0);expect(await page.evaluate(id=>localStorage.getItem(`piko:purchasing:${id}`),userId)).toBeNull();
 await page.getByLabel('Receive Susu UHT').fill('0.5');await expect(page.getByRole('button',{name:'Confirm Receipt'})).toBeEnabled();await page.getByRole('button',{name:'Confirm Receipt'}).click();await expect(page.getByRole('dialog',{name:'Review Receiving'})).toBeVisible();
});

for(const[status,code]of[[422,'INVALID_INPUT'],[409,'REVISION_CONFLICT']])test(`A first Barista receiving ${status} rejection permits corrected receiving`,async({page})=>{
 const writes=[];
 await page.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:userId,role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='purchase-requests')return response(route,200,{rows:[],total:0});
  if(path==='purchases')return response(route,200,{rows:[purchase()],total:1});
  if(path==='purchases/receivings'){writes.push({key:req.headers()['idempotency-key'],payload:req.postDataJSON()});return writes.length===1?route.fulfill({status,contentType:'application/json',body:JSON.stringify({error:{code,message:'Penerimaan ditolak.'}})}):response(route,200,{receivingId:purchaseId});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchases');await page.getByRole('button',{name:'Receive Goods'}).click();
 await page.getByLabel('Receive Susu UHT').fill('0.5');await page.getByRole('button',{name:'Confirm Receipt'}).click();await page.getByRole('button',{name:'Confirm & Post'}).click();
 await expect(page.getByText('Penerimaan ditolak.',{exact:true})).toBeVisible();await expect(page.getByText('Check last operation')).toHaveCount(0);
 await expect(page.getByLabel('Receive Susu UHT')).toBeEnabled();
 expect(await page.evaluate(id=>localStorage.getItem(`piko:purchasing:${id}`),userId)).toBeNull();
 await page.getByLabel('Receive Susu UHT').fill('0.25');await page.getByRole('button',{name:'Confirm Receipt'}).click();await page.getByRole('button',{name:'Confirm & Post'}).click();await expect(page.getByText('Receipt posted and recorded.')).toBeVisible();
 expect(writes).toHaveLength(2);expect(writes[0].key).not.toBe(writes[1].key);expect(writes[1].payload.lines[0].quantity).toBe('0.25');
});

test('Uncertain Barista receiving retains the same journal after a 422 retry',async({page})=>{
 const writes=[];
 await page.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:userId,role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});
  if(path==='purchase-requests')return response(route,200,{rows:[],total:0});
  if(path==='purchases')return response(route,200,{rows:[purchase()],total:1});
  if(path==='purchases/receivings'){writes.push({key:req.headers()['idempotency-key'],payload:req.postDataJSON()});return route.fulfill({status:writes.length===1?503:422,contentType:'application/json',body:JSON.stringify({error:{code:'INVALID_INPUT',message:'Penerimaan ditolak.'}})});}
  return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.goto('/purchases');await page.getByRole('button',{name:'Receive Goods'}).click();
 await page.getByLabel('Receive Susu UHT').fill('0.5');await page.getByRole('button',{name:'Confirm Receipt'}).click();await page.getByRole('button',{name:'Confirm & Post'}).click();
 await expect(page.getByText('Check last operation')).toBeVisible();await page.reload();await page.getByRole('button',{name:'Retry Same Operation'}).click();await expect(page.getByText(/Penerimaan ditolak\./)).toBeVisible();
 await expect(page.getByText('Check last operation')).toBeVisible();await expect(page.getByRole('button',{name:'Receive Goods'})).toBeDisabled();expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
 expect(await page.evaluate(id=>localStorage.getItem(`piko:purchasing:${id}`),userId)).not.toBeNull();
});
