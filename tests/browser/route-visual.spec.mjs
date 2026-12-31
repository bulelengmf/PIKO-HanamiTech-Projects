import {test,expect} from '@playwright/test';
const routes=['/login','/stock','/management/categories','/management/items','/management/opening','/management/reports','/management/users','/usage','/purchase-requests','/purchases','/labels','/stock-counts','/route-tidak-ada'];
for(const [width,height] of [[1440,900],[1280,800],[1024,768],[820,1180],[768,1024],[390,844],[360,800],[375,812],[320,568]]) {
  test(`all routes render at ${width}`,async({page},info)=>{
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.route('**/api/v1/**',async route=>{
if(route.request().method()!=='GET')throw new Error('Visual QA must never post inventory');
const path=new URL(route.request().url()).pathname;
const data=path.endsWith('auth/me')?{user_id:'11111111-1111-4111-8111-111111111111',role:'management',display_name:'QA Management',is_active:true,provisioning_state:'ready'}:path.endsWith('categories')?[{id:'22222222-2222-4222-8222-222222222222',name:'Susu',is_active:true}]:path.endsWith('inventory/balances')?[{id:'33333333-3333-4333-8333-333333333333',category_id:'22222222-2222-4222-8222-222222222222',category:'Susu',sku:'QA-SUSU',name:'Susu UHT',base_unit:'pcs',minimum_qty:null,is_active:true,quantity:null,revision:null,reference_price_idr:'17000'}]:path.endsWith('management/reports')?{report:'stock',start:'2026-11-01',end:'2026-11-28',updated_at:'2026-11-28T00:00:00Z',total:0,summary:{known_value:null,missing_cost_count:0,ordered_known_value:'0',received_known_value:'0'},rows:[],item_totals:[]}:path.endsWith('management/users')?[]:{rows:[],total:0};
      await route.fulfill({json:{data}});
    });
    for(const path of routes){
      await page.goto(path);
// Sembunyikan chrome development Next.js saja; UI halaman tetap berasal dari aplikasi.
await page.evaluate(()=>document.querySelectorAll('nextjs-portal').forEach(node=>node.remove()));
      await expect(path==='/login'?page.getByRole('button',{name:'Masuk',exact:true}):path==='/usage'?page.getByRole('button',{name:'Tinjau pemakaian',exact:true}):path==='/stock'||path==='/purchase-requests'?page.getByRole('searchbox',{name:'Cari barang'}):path==='/purchases'?page.getByRole('tab',{name:/Daftar PO/}):path==='/stock-counts'?page.getByRole('button',{name:'Buat Opname'}):page.locator('h1')).toBeVisible();
      await expect(page.getByText('Memuat…',{exact:true})).toHaveCount(0);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path).toBe(true);
      const file=info.outputPath(path.replaceAll('/','_')+'.png');
      await page.screenshot({path:file,fullPage:true});
      const evidence={
        '/login':width===390?'/tmp/piko-uiux-login-mobile.png':null,
        '/stock':width===1440?'/tmp/piko-uiux-stock-desktop.png':width===768?'/tmp/piko-uiux-stock-tablet.png':width===390?'/tmp/piko-uiux-stock-mobile.png':null,
        '/purchase-requests':width===390?'/tmp/piko-uiux-requests-mobile.png':null,
        '/purchases':width===390?'/tmp/piko-uiux-purchasing-mobile.png':null,
        '/usage':width===390?'/tmp/piko-uiux-usage-mobile.png':null,
        '/stock-counts':width===390?'/tmp/piko-uiux-stock-counts-mobile.png':null,
        '/management/reports':width===1440?'/tmp/piko-uiux-reports-desktop.png':width===390?'/tmp/piko-uiux-reports-mobile.png':null,
      }[path];
      if(evidence)await page.screenshot({path:evidence,fullPage:true});
    }
  });
}
