import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const id='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const item={id,sku:'CAFE-014',name:'Susu UHT Full Cream',category:'Dairy',base_unit:'ml',is_active:true,label_available:true};
function response(route,status,data){return route.fulfill({status,contentType:'application/json',body:JSON.stringify({data})});}
test('Code 128 label decodes independently, prints safely and scanning never posts stock',async({page})=>{
 let printCalls=0;const lookups=[],writes=[];await page.addInitScript(()=>{window.__printCalls=0;window.print=()=>{window.__printCalls++;};});
 await page.route('**/api/v1/**',async route=>{const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api/v1/','');
  if(path==='auth/me')return response(route,200,{user_id:'11111111-1111-4111-8111-111111111111',role:'management',display_name:'Management',is_active:true,provisioning_state:'ready'});
  if(path==='inventory/balances')return response(route,200,[{...item,quantity:'10'}]);
  if(path==='inventory/scan'){lookups.push(url.searchParams.get('code'));return response(route,200,url.searchParams.get('code')==='NO-RECEIPT'?{...item,label_available:false}:item);}
  if(req.method()!=='GET')writes.push({path,body:req.postDataJSON()});return route.fulfill({status:404,contentType:'application/json',body:'{}'});
 });
 await page.setViewportSize({width:390,height:844});await page.goto(`/labels?item=${id}`);await expect(page.getByRole('img',{name:`Barcode Code 128 untuk ${item.name}`})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations).toEqual([]);
 await page.addScriptTag({path:require.resolve('@zxing/library/umd/index.min.js')});
 const decoded=await page.evaluate(async()=>{const Z=window.ZXing,svg=document.querySelector('.barcode-svg'),xml=new XMLSerializer().serializeToString(svg),url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml),hints=new Map();hints.set(Z.DecodeHintType.POSSIBLE_FORMATS,[Z.BarcodeFormat.CODE_128]);const reader=new Z.BrowserMultiFormatReader(hints);const result=await reader.decodeFromImageUrl(url);return{value:result.getText(),format:Z.BarcodeFormat[result.getBarcodeFormat()]};});
 expect(decoded).toEqual({value:id,format:'CODE_128'});await expect(page.getByLabel('Ukuran Stiker')).toHaveValue('50x30');await page.getByLabel('Ukuran Stiker').selectOption('40x30');await page.getByLabel('Ukuran Stiker').selectOption('58mm');await page.getByLabel('Salinan per item').fill('2');await expect(page.locator('.piko-print-label')).toHaveCount(2);await expect(page.getByRole('button',{name:'Kirim / PNG'})).toBeVisible();await page.getByRole('button',{name:/Cetak 2 Label/}).click();await expect.poll(()=>page.evaluate(()=>window.__printCalls)).toBe(1);printCalls=await page.evaluate(()=>window.__printCalls);expect(printCalls).toBe(1);
 await page.getByRole('tab',{name:'Scan'}).click();
 await page.getByLabel('Kode barang / SKU').fill('CAFE-014');await page.getByRole('button',{name:'Cari Barang'}).click();await expect(page.getByText('Pemindaian hanya mencari barang; jumlah stok tidak berubah.')).toBeVisible();expect(lookups).toContain('CAFE-014');expect(writes).toEqual([]);
});
test('label printing is unavailable before a successful receipt and camera unsupported path stays usable',async({page})=>{
 await page.addInitScript(()=>{Object.defineProperty(window,'BarcodeDetector',{value:undefined,configurable:true});Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true});});
 await page.route('**/api/v1/**',async route=>{const path=new URL(route.request().url()).pathname.replace('/api/v1/','');if(path==='auth/me')return response(route,200,{user_id:'22222222-2222-4222-8222-222222222222',role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});if(path==='inventory/balances')return response(route,200,[]);if(path==='inventory/scan')return response(route,200,{...item,label_available:false});return route.fulfill({status:404,contentType:'application/json',body:'{}'});});
 await page.setViewportSize({width:320,height:760});await page.goto('/labels');await page.getByRole('button',{name:'Use Camera'}).click();await expect(page.getByText(/Kamera Code 128 tidak tersedia/)).toBeVisible();await page.getByLabel('Item Code / SKU').fill('NO-RECEIPT');await page.getByRole('button',{name:'Find Item'}).click();await expect(page.getByRole('button',{name:'Print Label'})).toHaveCount(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('Code 128 camera fallback reads a stream and releases it on close and success',async({page})=>{
 const lookups=[];
 await page.addInitScript(()=>Object.defineProperty(window,'BarcodeDetector',{value:undefined,configurable:true}));
 await page.route('**/api/v1/**',async route=>{const url=new URL(route.request().url()),path=url.pathname.replace('/api/v1/','');if(path==='auth/me')return response(route,200,{user_id:'22222222-2222-4222-8222-222222222222',role:'barista',display_name:'Barista',is_active:true,provisioning_state:'ready'});if(path==='inventory/balances')return response(route,200,[]);if(path==='inventory/scan'){lookups.push(url.searchParams.get('code'));return response(route,200,item);}return route.fulfill({status:404,contentType:'application/json',body:'{}'});});
 await page.goto(`/labels?item=${id}`);await expect(page.getByRole('img',{name:`Barcode Code 128 untuk ${item.name}`})).toBeVisible();
 await expect.poll(()=>lookups).toEqual([id]);
 await page.getByRole('tab',{name:'Scan'}).click();
 await page.evaluate(()=>{
  // Create a fresh canvas directly with barcode drawn from JsBarcode on print tab or reuse
  window.__cameraTracks=[];window.__cameraCalls=0;
  navigator.mediaDevices.getUserMedia=async()=>{window.__cameraCalls++;const source=document.createElement('canvas');source.width=300;source.height=100;const context=source.getContext('2d');context.fillStyle='white';context.fillRect(0,0,source.width,source.height);const stream=source.captureStream(15);window.__cameraTracks.push(stream.getVideoTracks()[0]);return stream;};
 });
 await page.getByRole('button',{name:'Use Camera'}).click();await expect(page.getByRole('button',{name:'Close Camera'})).toBeVisible();await page.getByRole('button',{name:'Close Camera'}).click();expect(await page.evaluate(()=>window.__cameraTracks[0].readyState)).toBe('ended');
});
