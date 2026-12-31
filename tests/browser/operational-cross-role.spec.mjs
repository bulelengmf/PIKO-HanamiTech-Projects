// Real write scenario A+B+I, NEVER run against the current operational inventory.
// The disposable-target flag is an operator attestation, not proof of isolation. Verify isolation
// independently before opt-in. Fixtures remain as append-only history; no destructive cleanup.
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { browserTestOrigin, requireBrowserFixtureTarget } from '../../scripts/cloud-target.mjs';

test.use({ trace:'off', screenshot:'off', video:'off' });
test('real isolated A+B+I: Barista request, Purchaser decisions and receiving, Management proof, persistent role views',{
 skip:!process.env.PIKO_BROWSER_FIXTURES,
},async({browser})=>{
 test.setTimeout(120000);
 // A configured but unproven target fails here, before any context, request or fixture write.
 requireBrowserFixtureTarget(process.env);
 expect(process.env.PIKO_DISPOSABLE_TEST_TARGET).toBe('verified');
 const origin=browserTestOrigin(process.env),marker='Crossrole '+randomUUID();
 const contexts=[];
 async function contextFor(role){
  // Manual contexts never start tracing or video recording; credentials are never attached/logged.
  const context=await browser.newContext({baseURL:origin,recordVideo:undefined,viewport:role==='management'?{width:1440,height:900}:{width:390,height:844}});
  contexts.push(context);context.setDefaultTimeout(15000);
  const identity=await context.request.get('/login');expect(identity.status()).toBe(200);expect(await identity.text()).toContain('<title>Piko');
  const login=await context.request.post('/api/v1/auth/login',{headers:{Origin:origin},data:{email:`piko.${role}@example.test`,password:process.env.PIKO_DEV_PASSWORD}});
  expect(login.status()).toBe(200);
  expect(await data(context,'auth/me')).toMatchObject({role,display_name:'Dev '+role,is_active:true,provisioning_state:'ready'});
  const home=await context.request.get('/');expect(new URL(home.url()).pathname).toBe('/stock');
  return context;
 }
 async function data(context,path,body){
  const response=body===undefined?await context.request.get('/api/v1/'+path):await context.request.post('/api/v1/'+path,{headers:{Origin:origin,'Idempotency-Key':randomUUID()},data:body});
  expect(response.status()).toBe(200);return (await response.json()).data;
 }
 const posted=(page,path)=>page.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/'+path&&response.request().method()==='POST');
 try{
  const manager=await contextFor('management'),barista=await contextFor('barista'),purchaser=await contextFor('purchaser');
  const category=await data(manager,'categories',{name:marker,is_active:true}),items=[];
  for(let index=0;index<2;index++){
   const item={name:marker+' '+(index===0?'dibeli':'tidak dibeli'),sku:'X-'+randomUUID()};
   item.id=await data(manager,'items',{category_id:category,sku:item.sku,name:item.name,base_unit:'pcs',minimum_qty:'0',is_active:true});
   const opening=await data(manager,'inventory/opening-balances',{item_id:item.id,quantity:'0',expected_unit:'pcs',actual_unit_cost:index===0?'100':null,cost_evidence:index===0?'Synthetic zero-opening fixture':null});
   expect(opening.quantity).toBe('0');expect(opening.inventoryValue).toBe(index===0?'0':null);items.push(item);
  }
  const baristaPage=await barista.newPage();await baristaPage.goto('/purchase-requests');
  for(const item of items){await baristaPage.getByRole('combobox',{name:'Barang aktif',exact:true}).selectOption(item.id);await baristaPage.getByRole('button',{name:'Tambah barang',exact:true}).click();await baristaPage.getByLabel('Jumlah '+item.name,{exact:true}).fill('2');}
  await baristaPage.getByLabel('Catatan · Opsional',{exact:true}).fill(marker);
  await baristaPage.getByRole('button',{name:'Tinjau permintaan',exact:true}).click();
  const submitted=posted(baristaPage,'purchase-requests');
  await baristaPage.getByRole('dialog',{name:'Tinjau permintaan',exact:true}).getByRole('button',{name:'Kirim permintaan',exact:true}).click();
  const requestResponse=await submitted;expect(requestResponse.status()).toBe(200);
  const requestId=(await requestResponse.json()).data.requestId;
  expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
  await expect(baristaPage.getByText('Permintaan tersimpan.',{exact:true})).toBeVisible();

  const purchasePage=await purchaser.newPage();await purchasePage.goto('/purchase-requests');
  const requestCard=purchasePage.getByRole('article').filter({hasText:marker});
  await expect(requestCard.getByRole('heading',{name:'Permintaan '+requestId.slice(0,8),exact:true})).toBeVisible();
  const bought=requestCard.getByRole('listitem').filter({hasText:items[0].name}),notBought=requestCard.getByRole('listitem').filter({hasText:items[1].name});
  await bought.getByRole('button',{name:'Tandai dibeli',exact:true}).click();
  await purchasePage.getByRole('dialog',{name:'Konfirmasi keputusan line',exact:true}).getByRole('button',{name:'Konfirmasi keputusan',exact:true}).click();
  await expect(bought.getByText('Dibeli',{exact:true})).toBeVisible();
  const reason='Synthetic supplier does not stock this item';
  await notBought.getByLabel('Alasan tidak membeli '+items[1].name,{exact:true}).fill(reason);
  await notBought.getByRole('button',{name:'Tidak dibeli',exact:true}).click();
  await purchasePage.getByRole('dialog',{name:'Konfirmasi keputusan line',exact:true}).getByRole('button',{name:'Konfirmasi keputusan',exact:true}).click();
  await expect(notBought.getByText('Alasan: '+reason,{exact:true})).toBeVisible();
  await purchasePage.getByRole('link',{name:'Lanjut ke pembelian',exact:true}).click();
  await purchasePage.getByRole('combobox',{name:'Permintaan',exact:true}).selectOption(requestId);
  await expect(purchasePage.getByRole('button',{name:'Tambahkan ke pesanan '+items[1].name,exact:true})).toHaveCount(0);
  await purchasePage.getByRole('button',{name:'Tambahkan ke pesanan '+items[0].name,exact:true}).click();
  await purchasePage.getByLabel('Harga '+items[0].name,{exact:true}).fill('12500');
  await purchasePage.getByRole('button',{name:'Tinjau pesanan',exact:true}).click();
  const ordered=posted(purchasePage,'purchases');
  await purchasePage.getByRole('dialog',{name:'Tinjau pesanan',exact:true}).getByRole('button',{name:'Konfirmasi & posting',exact:true}).click();
  const orderResponse=await ordered;expect(orderResponse.status()).toBe(200);const purchaseId=(await orderResponse.json()).data.purchaseId;
  await expect(purchasePage.getByText('Pesanan tersimpan.',{exact:true})).toBeVisible();
  await purchasePage.goto('/purchases');
  const purchaserOrder=purchasePage.getByRole('article').filter({has:purchasePage.getByRole('heading',{name:'Pesanan '+purchaseId.slice(0,8),exact:true})});
  await expect(purchaserOrder.getByLabel('Terima '+items[0].name,{exact:true})).toHaveCount(0);
  const receivingPage=await barista.newPage();await receivingPage.goto('/purchases');
  const orderCard=receivingPage.getByRole('article').filter({has:receivingPage.getByRole('heading',{name:'Pesanan '+purchaseId.slice(0,8),exact:true})});
  await orderCard.getByLabel('Terima '+items[0].name,{exact:true}).fill('2');
  await orderCard.getByRole('button',{name:'Tinjau penerimaan',exact:true}).click();
  const received=posted(receivingPage,'purchases/receivings');
  await receivingPage.getByRole('dialog',{name:'Tinjau penerimaan',exact:true}).getByRole('button',{name:'Konfirmasi & posting',exact:true}).click();
  const receivedResponse=await received;expect(receivedResponse.status()).toBe(200);
  const receiving=(await receivedResponse.json()).data;
  expect(receiving.purchaseId).toBe(purchaseId);expect(receiving.lines).toHaveLength(1);
  await expect(receivingPage.getByText('Penerimaan terposting dan tercatat.',{exact:true})).toBeVisible();

  const balances=await data(manager,'inventory/balances');
  expect(balances.find(item=>item.id===items[0].id)).toMatchObject({quantity:'2.000000',cost_is_complete:true});
  expect(balances.find(item=>item.id===items[1].id)).toMatchObject({quantity:'0.000000',cost_is_complete:false});
  const history=await data(manager,'inventory/movements?item_id='+items[0].id);
  expect(history.total).toBe(2);expect(history.rows.filter(row=>row.movement_type==='RECEIVING')).toMatchObject([{id:receiving.lines[0].movementId,item_id:items[0].id,quantity:'2'}]);
  expect(history.rows.find(row=>row.movement_type==='OPENING_BALANCE').quantity).toBe('0');
  const skipped=await data(manager,'inventory/movements?item_id='+items[1].id);
  expect(skipped.total).toBe(1);expect(skipped.rows[0]).toMatchObject({movement_type:'OPENING_BALANCE',quantity:'0'});
  const persisted=(await data(manager,'purchase-requests/'+requestId)).rows[0];
  expect(persisted.lines.find(line=>line.item_id===items[1].id)).toMatchObject({decision:'not_bought',reason});

  async function assertBaristaStatus(){
   const card=baristaPage.getByRole('article').filter({hasText:marker});
   await expect(card.getByText('Diproses',{exact:true})).toBeVisible();
   await expect(card.getByRole('listitem').filter({hasText:items[0].name}).getByText('Dibeli',{exact:true})).toBeVisible();
   await expect(card.getByRole('listitem').filter({hasText:items[1].name}).getByText('Tidak dibeli',{exact:true})).toBeVisible();
   await expect(card.getByText('Alasan: '+reason,{exact:true})).toBeVisible();
  }
  await baristaPage.reload();await assertBaristaStatus();
  await baristaPage.getByRole('button',{name:'Keluar',exact:true}).click();await expect(baristaPage).toHaveURL(/\/login$/);
  // Authenticate through the real endpoint so a failed locator cannot print a password fill value.
  const relogin=await barista.request.post('/api/v1/auth/login',{headers:{Origin:origin},data:{email:'piko.barista@example.test',password:process.env.PIKO_DEV_PASSWORD}});
  expect(relogin.status()).toBe(200);
  await baristaPage.goto('/purchase-requests');await assertBaristaStatus();
 }finally{for(const context of contexts.reverse())await context.close();}
});
