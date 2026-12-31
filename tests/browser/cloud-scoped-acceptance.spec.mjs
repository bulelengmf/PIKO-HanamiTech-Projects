import { readFile, stat } from 'node:fs/promises';
import { Client } from 'pg';
import { test, expect } from '@playwright/test';
import { browserTestOrigin, resolveProjectRef, validateTarget } from '../../scripts/cloud-target.mjs';
import { TestScope } from '../helpers/scoped-acceptance.mjs';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });
test('approved TEST records survive request, decision, receiving and role sessions', async ({ browser }) => {
  test.setTimeout(180000);
  const PROJECT_REF = resolveProjectRef(process.env);
  if (process.env.PIKO_APPROVED_SYNTHETIC_WRITE !== PROJECT_REF || !process.env.PIKO_ACCEPTANCE_STATE)
    throw new Error('Explicit scoped acceptance approval and private state are required');
  const file = process.env.PIKO_ACCEPTANCE_STATE;
  if (((await stat(file)).mode & 0o077) !== 0) throw new Error('Acceptance state must be private');
  const { runPrefix, actors, items, protectedAccountRevisions } = JSON.parse(await readFile(file, 'utf8'));
  const baseline = JSON.parse(await readFile(new URL('../../.backups/2026-11-20T16-37-10-303Z/protected-baseline.json', import.meta.url), 'utf8'));
  if (!Array.isArray(protectedAccountRevisions) || protectedAccountRevisions.length !== 6) throw new Error('Protected account revisions are required');
  const scope = new TestScope(runPrefix), origin = browserTestOrigin(process.env);
  if (!Array.isArray(items) || items.length < 2 || items[0].base_unit !== 'pcs') throw new Error('Two TEST items, first pcs, are required');
  const chosen = items.slice(0, 2), notes = `${runPrefix}browser-request`, db = new Client(validateTarget(process.env));
  const contexts = [], pages = {};
  let requestId, purchaseId, existingReceipt=false;
  const register = (kind, id, marker) => scope.register(kind, id, { runPrefix, marker, readConfirmed: true });
  async function rows(sql, values = []) { return (await db.query(sql, values)).rows; }
  async function protectedUnchanged() {
    const revisions = await rows('select user_id,revision::text from piko_private.app_users where user_id=any($1::uuid[]) order by user_id', [protectedAccountRevisions.map(actor=>actor.user_id)]);
    expect(revisions).toEqual(protectedAccountRevisions);
    const parts = Object.keys(baseline).map(table=>{
      if (!/^[a-z_]+$/.test(table)) throw new Error('Invalid protected baseline table');
      const source=table==='auth_users'?'auth.users':`piko_private."${table}"`, row=table==='app_users'?"to_jsonb(t)-'revision'":'to_jsonb(t)';
      return `select '${table}' name,coalesce(array_agg(md5((${row})::text)),'{}') hashes from ${source} t`;
    });
    for (const row of await rows(parts.join(' union all '))) {
      const hashes=[...row.hashes];
      for (const expected of baseline[row.name]) { const index=hashes.indexOf(expected); if(index<0) throw new Error(`Protected baseline changed: ${row.name}`); hashes.splice(index,1); }
    }
  }
  async function guard() {
    await protectedUnchanged();
    for (const role of ['management', 'barista', 'purchaser']) {
      const actor = actors[role];
      const [found] = await rows(`select a.user_id,a.display_name from piko_private.app_users a join auth.users u on u.id=a.user_id
        where a.user_id=$1 and a.role=$2 and a.is_active and a.provisioning_state='ready' and u.email=$3
        and a.display_name=$4 and starts_with(a.display_name,$5)`, [actor.id, role, actor.email, actor.name, runPrefix]);
      if (!found) throw new Error('TEST actor ownership not proven');
      register('account', found.user_id, found.display_name); scope.require('account', actor.id);
    }
    for (const item of chosen) {
      const [found] = await rows(`select i.id,i.name,c.id category_id,c.name category_name from piko_private.items i
        join piko_private.categories c on c.id=i.category_id where i.id=$1 and i.name=$2 and i.sku=$3 and i.base_unit=$4
        and i.is_active and c.is_active and starts_with(i.name,$5) and starts_with(i.sku,$5) and starts_with(c.name,$5)`, [item.id,item.name,item.sku,item.base_unit,runPrefix]);
      if (!found) throw new Error('TEST item ownership not proven');
      register('category', found.category_id, found.category_name); register('item', found.id, found.name); scope.require('item', item.id);
    }
    if (requestId) {
      const [request] = await rows('select id,notes from piko_private.purchase_requests where id=$1 and notes=$2 and requested_by=$3', [requestId,notes,actors.barista.id]);
      if (!request) throw new Error('TEST request ownership not proven');
      register('request', request.id, request.notes); scope.require('request', requestId);
      const lines = await rows('select id,item_id from piko_private.purchase_request_lines where request_id=$1', [requestId]);
      if (lines.length !== 2) throw new Error('Unexpected TEST request lines');
      for (const line of lines) { scope.require('item', line.item_id); register('request_line', line.id, request.notes); scope.require('request_line', line.id); }
    }
    if (purchaseId) {
      const lines = await rows(`select p.id,l.id line_id,l.request_line_id,l.item_id from piko_private.purchases p
        join piko_private.purchase_lines l on l.purchase_id=p.id where p.id=$1 and p.request_id=$2 and p.created_by=$3`, [purchaseId,requestId,actors.purchaser.id]);
      if (lines.length !== 1 || lines[0].item_id !== chosen[0].id) throw new Error('TEST purchase ownership not proven');
      register('purchase', purchaseId, notes); scope.require('purchase', purchaseId);
      for (const line of lines) { scope.require('item',line.item_id); scope.require('request_line',line.request_line_id); register('purchase_line',line.line_id,notes); scope.require('purchase_line',line.line_id); }
    }
  }
  async function login(context, role) {
    await guard();
    const response = await context.request.post('/api/v1/auth/login', { headers: { Origin: origin }, data: { email: actors[role].email, password: actors[role].password } });
    expect(response.status()).toBe(200);
  }
  async function balances() {
    return rows('select item_id,qty_base::text,revision::text from piko_private.stock_balances where item_id=any($1::uuid[]) order by item_id', [chosen.map(item=>scope.require('item',item.id))]);
  }
  try {
    await db.connect(); await db.query('begin read only'); await guard();
    const before = await balances(); expect(before).toHaveLength(2);
    const existing = await rows('select id from piko_private.purchase_requests where notes=$1 and requested_by=$2',[notes,actors.barista.id]);
    if(existing.length){
      expect(process.env.PIKO_RESUME_BROWSER_REQUEST).toBe('verified'); expect(existing).toHaveLength(1); requestId=existing[0].id; await guard();
      const purchases=await rows('select id from piko_private.purchases where request_id=$1',[scope.require('request',requestId)]);expect(purchases.length).toBeLessThanOrEqual(1);
      if(purchases.length){
        purchaseId=purchases[0].id;await guard();
        const receipts=await rows('select l.qty::text,l.unit_price::text from piko_private.receiving_lines l join piko_private.receivings r on r.id=l.receiving_id where r.purchase_id=$1',[scope.require('purchase',purchaseId)]);
        expect(receipts).toHaveLength(1);expect(receipts[0].qty).toMatch(/^1(?:\.0+)?$/);expect(receipts[0].unit_price).toMatch(/^1000(?:\.0+)?$/);existingReceipt=true;
      }
      const persisted=await rows('select requested_qty::text quantity from piko_private.purchase_request_lines where request_id=$1',[requestId]);
      expect(persisted).toHaveLength(2); for(const row of persisted)expect(row.quantity).toMatch(/^1(?:\.0+)?$/);
    }
    for (const role of ['barista','purchaser','management']) {
      const context = await browser.newContext({ baseURL: origin, recordVideo: undefined, viewport: role==='management'?{width:1440,height:900}:{width:390,height:844} });
      contexts.push(context); await login(context,role); pages[role]=await context.newPage();
    }
    const barista=pages.barista, purchaser=pages.purchaser;
    await barista.goto('/purchase-requests');
    if(!requestId){
    for (const item of chosen) {
      await barista.getByRole('combobox',{name:'Barang aktif'}).selectOption(item.id);
      await barista.getByRole('button',{name:'Tambah barang',exact:true}).click();
      await barista.getByRole('textbox',{name:`Jumlah ${item.name}`,exact:true}).fill('1');
    }
    await barista.getByLabel('Catatan · Opsional').fill(notes);
    await barista.getByRole('button',{name:'Tinjau permintaan',exact:true}).click();
    await guard();
    await barista.getByRole('dialog',{name:'Tinjau permintaan',exact:true}).getByRole('button',{name:'Kirim permintaan',exact:true}).click();
    await expect(barista.getByRole('status')).toContainText('Permintaan tersimpan');
    const requests=await rows('select id from piko_private.purchase_requests where notes=$1 and requested_by=$2',[notes,actors.barista.id]);
    expect(requests).toHaveLength(1); requestId=requests[0].id; await guard();
    }
    await purchaser.goto('/purchase-requests');
    const request=purchaser.getByRole('article').filter({hasText:notes}); await expect(request).toHaveCount(1);
    for (const [index,item] of chosen.entries()) {
      const [persisted]=await rows('select decision from piko_private.purchase_request_lines where request_id=$1 and item_id=$2',[requestId,item.id]);
      if(persisted.decision!=='pending'){expect(persisted.decision).toBe(index?'not_bought':'buy');continue;}
      const line=request.getByRole('listitem').filter({hasText:item.sku});
      if (index) await line.getByRole('textbox',{name:`Alasan tidak membeli ${item.name}`}).fill(`${runPrefix}not-needed`);
      await line.getByRole('button',{name:index?'Tidak dibeli':'Tandai dibeli',exact:true}).click();
      await guard(); const response=purchaser.waitForResponse(r=>r.url().endsWith('/purchase-requests/decisions')&&r.request().method()==='POST');
      await purchaser.getByRole('dialog',{name:'Konfirmasi keputusan line'}).getByRole('button',{name:'Konfirmasi keputusan',exact:true}).click();
      expect((await response).status()).toBe(200);
      await expect(line.getByRole('button',{name:'Tandai dibeli',exact:true})).toHaveCount(0);
    }
    const decisions=await rows('select item_id,decision,decision_reason from piko_private.purchase_request_lines where request_id=$1',[requestId]);
    expect(decisions.find(line=>line.item_id===chosen[0].id)?.decision).toBe('buy');
    expect(decisions.find(line=>line.item_id===chosen[1].id)).toMatchObject({decision:'not_bought',decision_reason:`${runPrefix}not-needed`});
    expect(await balances()).toEqual(before);
    await purchaser.goto('/purchases');
    if(!purchaseId){
    await purchaser.getByRole('combobox',{name:'Permintaan',exact:true}).selectOption(requestId);
    await purchaser.getByRole('button',{name:`Tambahkan ke pesanan ${chosen[0].name}`,exact:true}).click();
    await purchaser.getByRole('textbox',{name:`Jumlah pesanan ${chosen[0].name}`,exact:true}).fill('1');
    await purchaser.getByRole('textbox',{name:`Harga ${chosen[0].name}`,exact:true}).fill('1000');
    await purchaser.getByRole('button',{name:'Tinjau pesanan',exact:true}).click();
    await guard(); await purchaser.getByRole('dialog',{name:'Tinjau pesanan',exact:true}).getByRole('button',{name:'Konfirmasi & posting',exact:true}).click();
    await expect(purchaser.getByRole('status')).toContainText('tersimpan');
    const purchases=await rows('select id from piko_private.purchases where request_id=$1 and created_by=$2',[requestId,actors.purchaser.id]);
    expect(purchases).toHaveLength(1); purchaseId=purchases[0].id; await guard();
    }
    const purchase=purchaser.getByRole('article').filter({hasText:`Pesanan ${purchaseId.slice(0,8)}`});
await expect(purchase.getByRole('textbox',{name:`Terima ${chosen[0].name}`,exact:true})).toHaveCount(0);
    if(!existingReceipt){
await barista.goto('/purchases');
const receiptOrder=barista.getByRole('article').filter({hasText:`Pesanan ${purchaseId.slice(0,8)}`});
await receiptOrder.getByRole('textbox',{name:`Terima ${chosen[0].name}`,exact:true}).fill('1');
await receiptOrder.getByRole('button',{name:'Tinjau penerimaan',exact:true}).click();
await guard(); await barista.getByRole('dialog',{name:'Tinjau penerimaan',exact:true}).getByRole('button',{name:'Konfirmasi & posting',exact:true}).click();
await expect(barista.getByRole('status')).toContainText('Penerimaan terposting');
    }
    const after=await balances();
    for (const row of after) { const prior=before.find(value=>value.item_id===row.item_id); if(row.item_id===chosen[0].id) expect(BigInt(row.qty_base.replace(/\.0+$/,''))-BigInt(prior.qty_base.replace(/\.0+$/,''))).toBe(existingReceipt?0n:1n); else expect(row).toEqual(prior); }
    const movements=await rows(`select m.id,m.delta_base_qty::text,l.unit_price::text unit_cost,m.operation_id from piko_private.inventory_movements m
      join piko_private.receiving_lines l on l.movement_id=m.id join piko_private.receivings r on r.id=l.receiving_id
where r.purchase_id=$1 and m.item_id=$2 and m.movement_type='RECEIVING' and m.posted_by=$3`,[purchaseId,chosen[0].id,actors.barista.id]);
    expect(movements).toHaveLength(1); expect(movements[0].delta_base_qty).toMatch(/^1(?:\.0+)?$/); expect(movements[0].unit_cost).toMatch(/^1000(?:\.0+)?$/);
expect((await rows('select id from piko_private.audit_events where operation_id=$1 and actor_id=$2',[movements[0].operation_id,actors.barista.id])).length).toBeGreaterThan(0);
    await purchaser.reload(); await expect(purchase).toContainText('diterima 1 pcs');
    await pages.management.goto('/management/reports'); await pages.management.getByRole('combobox',{name:'Laporan',exact:true}).selectOption('purchases');
    await pages.management.getByRole('button',{name:'Tampilkan laporan',exact:true}).click(); await expect(pages.management.getByRole('region',{name:'Ringkasan laporan'})).toContainText('Diterima, nilai diketahui');
    await purchaser.goto(`/labels?item=${chosen[0].id}`); await expect(purchaser.getByRole('img',{name:`Barcode Code 128 untuk ${chosen[0].name}`})).toBeVisible();
    await purchaser.getByLabel('Kode barang / SKU').fill(chosen[0].sku); await purchaser.getByRole('button',{name:'Cari barang',exact:true}).click();
    await expect(purchaser.getByRole('status')).toContainText('Barang dikenali'); await purchaser.emulateMedia({media:'print'});
    await expect(purchaser.locator('.piko-print-label')).toContainText(chosen[0].sku); expect(await balances()).toEqual(after); await protectedUnchanged();
  } finally { await Promise.all(contexts.map(context=>context.close())); if(db._connected) { await db.query('rollback'); await db.end(); } }
});
