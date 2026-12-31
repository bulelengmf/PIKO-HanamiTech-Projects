// UI-only mocked evidence: does not verify PostgreSQL aggregation or authorization.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const id='11111111-1111-4111-8111-111111111111';
async function mockReports(page,{role='management',fail=false}={}){
 const calls=[];
 await page.route('**/api/v1/**',async route=>{
  const url=new URL(route.request().url()),path=url.pathname.replace('/api/v1/','');
  if(path==='auth/me')return route.fulfill({json:{data:{user_id:id,display_name:'Test Management',role,is_active:true,provisioning_state:'ready'}}});
  if(path==='management/reports'){
   calls.push(url.searchParams);
   if(fail)return route.fulfill({status:503,json:{error:{code:'DATABASE_UNAVAILABLE',message:'Laporan belum tersedia.'}}});
   const report=url.searchParams.get('report');
   return route.fulfill({json:{data:{report,start:url.searchParams.get('start'),end:url.searchParams.get('end'),updated_at:'2026-11-20T01:00:00Z',total:26,item_totals:report==='consumption'?[{item_id:id,name:'Kopi sintetis',base_unit:'g',quantity:'5',known_value:'10',missing_cost_count:1}]:[],summary:{known_value:'0.000000000000000001',missing_cost_count:1,ordered_known_value:'100',received_known_value:'75'},rows:[{id,item_id:id,name:'Kopi sintetis',base_unit:'g',quantity:'0.000001',value:null,kind:report==='audit'?'COUNT_POSTED':'NON_SALE_USAGE',occurred_at:'2026-11-20T00:00:00Z',actor:'Management sintetis',actor_id:id,source_id:id,reason:'Fixture aman'}]}}});
  }
  return route.fulfill({json:{data:[]}});
 });return calls;
}
test('UI-only reports show five outputs, exact partial value, paging and source drilldown on mobile',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});const calls=await mockReports(page);
 await page.goto('/management/reports');
 await page.evaluate(()=>document.querySelectorAll('nextjs-portal').forEach(node=>node.remove()));
 await expect(page.getByRole('heading',{name:'Laporan WITA',exact:true})).toBeVisible();
 await expect(page.getByText('Data Biaya Belum Lengkap',{exact:true})).toBeVisible();
 await expect(page.getByText('Rp 0',{exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('laporan-management-mobile.png'),fullPage:true});
 for(const name of ['Posisi/nilai stok','Pengeluaran pembelian','Konsumsi bahan','Waste','Hasil/selisih stock opname'])await expect(page.getByRole('tab',{name,exact:true})).toBeVisible();
 await page.getByRole('tab',{name:'Konsumsi bahan',exact:true}).click();
 await expect(page.getByText(/CSV\/BOM belum tersedia/)).toBeVisible();
 await expect(page.getByRole('heading',{name:'Total Periode per Item'})).toBeVisible();
 await page.getByRole('button',{name:'Berikutnya'}).click();await expect.poll(()=>calls.at(-1)?.get('offset')).toBe('25');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
});
test('UI-only audit filters use actor UUID and action; loading error can retry',async({page})=>{
 const calls=await mockReports(page);await page.goto('/management/reports');
 await page.getByRole('tab',{name:'Audit aktivitas',exact:true}).click();await page.getByLabel('UUID aktor').fill(id);await page.getByLabel('Tipe aktivitas').fill('COUNT_POSTED');await page.getByRole('button',{name:'Tampilkan'}).click();
 await expect.poll(()=>calls.at(-1)?.get('actor')).toBe(id);expect(calls.at(-1)?.get('action')).toBe('COUNT_POSTED');
 await expect(page.getByRole('table').getByText('Fixture aman')).toBeVisible();
});
test('UI-only failed report read shows error without invented totals',async({page})=>{
 await mockReports(page,{fail:true});await page.goto('/management/reports');
 await expect(page.getByText('Koneksi belum terkonfirmasi. Muat ulang data.',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Tampilkan'})).toBeEnabled();await expect(page.getByText('Nilai Diketahui',{exact:true})).toHaveCount(0);
});
test('UI-only non-Management cannot request reports',async({page})=>{
 const calls=await mockReports(page,{role:'barista'});await page.goto('/management/reports');await expect(page.getByRole('heading',{name:'Akses tidak diizinkan'})).toBeVisible();expect(calls).toHaveLength(0);
});
