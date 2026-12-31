import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const item='22222222-2222-4222-8222-222222222222',countId='33333333-3333-4333-8333-333333333333';
test('barista counts, then management reviews cost and posts; mobile page remains accessible',async({page})=>{
 let count=null,role='barista';const posts=[];
 await page.route('**/api/v1/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname.replace('/api/v1/','');
  const body=request.method()==='POST'?request.postDataJSON():null;
  let data=null;
  if(path==='auth/me')data={user_id:role==='barista'?'11111111-1111-4111-8111-111111111111':'44444444-4444-4444-8444-444444444444',display_name:'Dev '+role,role,is_active:true,provisioning_state:'ready'};
  else if(path==='inventory/balances')data=[{id:item,sku:'T-COUNT',name:'Kopi Arabika',base_unit:'pcs',quantity:'2',is_active:true}];
  else if(path==='stock-counts'&&request.method()==='GET')data=count?[count]:[];
  else if(path===`stock-counts/${countId}`)data=count;
  else if(path===`stock-counts/${countId}/audit`)data=count?.status==='posted'?[{id:'55555555-5555-4555-8555-555555555555',actor:'Dev management',action:'COUNT_POSTED',occurred_at:'2026-11-18T01:10:00Z',operation_id:null,item_id:null,quantity:null}]:[];
  else if(path==='stock-counts'&&request.method()==='POST')data=count={id:countId,status:'draft',revision:1,created_by:'11111111-1111-4111-8111-111111111111',created_at:'2026-11-18T01:00:00Z',lines:[{item_id:item,sku:'T-COUNT',name:'Kopi Arabika',base_unit:'pcs',system_qty_snapshot:'2',stock_revision_snapshot:1,physical_qty:null,variance:null,positive_unit_cost:null,adjustment_movement_id:null}]};
  else if(path==='stock-counts/lines'){count.lines[0].physical_qty=body.physical_qty;count.lines[0].variance='1';count.revision++;data=count;}
  else if(path==='stock-counts/submit'){count.status='submitted';count.revision++;data=count;}
  else if(path==='stock-counts/approve'){count.status='approved';count.lines[0].positive_unit_cost=body.costs[0].unit_cost;count.revision++;data=count;}
  else if(path==='stock-counts/post'){posts.push({body,key:request.headers()['idempotency-key']});count.status='posted';count.revision++;data=count;}
  else if(path==='auth/logout')data={};
  await route.fulfill({status:data===null?404:200,json:{data}});
 });
 await page.setViewportSize({width:390,height:844});await page.goto('/stock-counts');
 const filterGroup=page.getByRole('group',{name:'Filter count status'});
 await expect(filterGroup.getByRole('button')).toHaveCount(4);
 const stages=page.getByLabel('Stock Count Stages');
 await expect(stages.getByRole('button')).toHaveCount(0);
 await expect(stages).not.toContainText(/[1-4]/);
 await page.getByRole('button',{name:'New Count'}).click();
 await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Create Draft (1)'}).click();
 await expect(page.getByText(/System:/)).toHaveCount(0);
 await page.getByRole('textbox',{name:'Physical qty Kopi Arabika'}).fill('3');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await page.getByRole('button',{name:'Submit Count'}).click();
 await page.getByRole('button',{name:'Lock & Submit'}).click();
  role='management';await page.reload();await page.getByRole('button',{name:/18 Nov 2026/}).click();
 await page.getByRole('textbox',{name:'Unit cost disetujui Kopi Arabika'}).fill('5');
 await page.getByRole('button',{name:'Setujui Adjustment'}).click();
 await page.getByRole('button',{name:'Posting Adjustment'}).click();
 await expect(page.getByText('Stok dan valuasi telah diposting.')).toBeVisible();
 expect(posts).toHaveLength(1);expect(posts[0].key).toBeTruthy();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 const accessibility=await new AxeBuilder({page}).analyze();expect(accessibility.violations).toEqual([]);
});

test('barcode lookup selects an existing draft line without changing its quantity',async({page})=>{
 const writes=[];
 await page.route('**/api/v1/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname.replace('/api/v1/','');
  if(request.method()==='POST')writes.push(path);
  let data=null;
  if(path==='auth/me')data={user_id:'11111111-1111-4111-8111-111111111111',display_name:'Barista',role:'barista',is_active:true,provisioning_state:'ready'};
  if(path==='inventory/balances')data=[{id:item,sku:'T-COUNT',name:'Kopi Arabika',base_unit:'pcs',quantity:'2',is_active:true}];
  if(path==='stock-counts')data=[{id:countId,status:'draft',revision:1,created_by:'11111111-1111-4111-8111-111111111111',created_at:'2026-11-18T01:00:00Z',lines:[]}];
  if(path===`stock-counts/${countId}`)data={id:countId,status:'draft',revision:1,created_by:'11111111-1111-4111-8111-111111111111',created_at:'2026-11-18T01:00:00Z',lines:[{item_id:item,sku:'T-COUNT',name:'Kopi Arabika',base_unit:'pcs',system_qty_snapshot:'2',stock_revision_snapshot:1,physical_qty:null,variance:null,positive_unit_cost:null,adjustment_movement_id:null}]};
  if(path==='inventory/scan')data={id:item,sku:'T-COUNT',name:'Kopi Arabika',base_unit:'pcs',is_active:true};
  await route.fulfill({status:data===null?404:200,json:{data}});
 });
 await page.goto('/stock-counts');
 await page.getByRole('button',{name:/18 Nov 2026/}).click();
 await expect(page.getByRole('textbox',{name:'Physical qty Kopi Arabika'})).toBeVisible();
 await page.getByRole('link',{name:'Scan',exact:true}).click();
 await page.getByLabel('Item Code / SKU').fill('T-COUNT');
 await page.getByRole('button',{name:'Find Item'}).click();
 await page.getByRole('button',{name:'Select for Count'}).click();
 await expect(page.getByRole('textbox',{name:'Physical qty Kopi Arabika'})).toBeFocused();
 await expect(page.getByRole('textbox',{name:'Physical qty Kopi Arabika'})).toHaveValue('');
 expect(writes).toEqual([]);
});
test('saved count with failed detail refresh locks stale draft mutations',async({page})=>{
 let count=null,saved=false;
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/',''),body=req.method()==='POST'?req.postDataJSON():null;let data=null;
  if(path==='auth/me')data={user_id:'11111111-1111-4111-8111-111111111111',display_name:'Barista',role:'barista',is_active:true,provisioning_state:'ready'};
  else if(path==='inventory/balances')data=[{id:item,sku:'T-COUNT',name:'Kopi Arabika',base_unit:'pcs',quantity:'2',is_active:true}];
  else if(path==='stock-counts'&&req.method()==='GET')data=count?[count]:[];
  else if(path==='stock-counts'&&req.method()==='POST')data=count={id:countId,status:'draft',revision:1,created_by:'11111111-1111-4111-8111-111111111111',created_at:'2026-11-18T01:00:00Z',lines:[{item_id:item,sku:'T-COUNT',name:'Kopi Arabika',base_unit:'pcs',system_qty_snapshot:'2',stock_revision_snapshot:1,physical_qty:null,variance:null,positive_unit_cost:null,adjustment_movement_id:null}]};
  else if(path===`stock-counts/${countId}`)data=saved?null:count;
  else if(path==='stock-counts/lines'){saved=true;count.lines[0].physical_qty=body.physical_qty;count.lines[0].variance='1';count.revision++;data=count;}
  await route.fulfill({status:data===null?503:200,json:{data}});
 });
 await page.goto('/stock-counts');await page.getByRole('button',{name:'New Count'}).click();await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Create Draft (1)'}).click();
 await page.getByRole('textbox',{name:'Physical qty Kopi Arabika'}).fill('3');await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(page.getByText('Count saved as Draft. Sync failed; actions locked. Refresh before continuing.')).toBeVisible();await expect(page.getByRole('button',{name:'Save',exact:true})).toBeDisabled();
});
test('failed stock-count action clears the previous success feedback',async({page})=>{
 let count=null;
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/',''),body=req.method()==='POST'?req.postDataJSON():null;let data=null;
  if(path==='auth/me')data={user_id:'11111111-1111-4111-8111-111111111111',display_name:'Barista',role:'barista',is_active:true,provisioning_state:'ready'};
  else if(path==='inventory/balances')data=[{id:item,sku:'T-COUNT',name:'Kopi Arabika',base_unit:'pcs',quantity:'2',is_active:true}];
  else if(path==='stock-counts'&&req.method()==='GET')data=count?[count]:[];
  else if(path==='stock-counts'&&req.method()==='POST')data=count={id:countId,status:'draft',revision:1,created_by:'11111111-1111-4111-8111-111111111111',created_at:'2026-11-18T01:00:00Z',lines:[{item_id:item,sku:'T-COUNT',name:'Kopi Arabika',base_unit:'pcs',system_qty_snapshot:'2',stock_revision_snapshot:1,physical_qty:null,variance:null,positive_unit_cost:null,adjustment_movement_id:null}]};
  else if(path===`stock-counts/${countId}`)data=count;
  else if(path==='stock-counts/lines'){count.lines[0].physical_qty=body.physical_qty;count.lines[0].variance='1';count.revision++;data=count;}
  else if(path==='stock-counts/submit')return route.fulfill({status:409,json:{error:{code:'STALE_COUNT',message:'Revisi berubah pada sesi lain.'}}});
  await route.fulfill({status:data===null?404:200,json:{data}});
 });
 await page.goto('/stock-counts');await page.getByRole('button',{name:'New Count'}).click();await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Create Draft (1)'}).click();
 await page.getByRole('textbox',{name:'Physical qty Kopi Arabika'}).fill('3');await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(page.getByText('Count saved as Draft.')).toBeVisible();
 await page.getByRole('button',{name:'Submit Count'}).click();
 await page.getByRole('button',{name:'Lock & Submit'}).click();
 await expect(page.getByText('Stock or count data changed since snapshot. Refresh and start a new count session.')).toBeVisible();
 await expect(page.getByText('Count saved as Draft.',{exact:true})).toHaveCount(0);
});
