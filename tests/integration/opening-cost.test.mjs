import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { requireApprovedOperationalTestTarget as validateTarget } from '../../scripts/cloud-target.mjs';const PROJECT_REF=process.env.SUPABASE_PROJECT_REF||"__unset__";

// This fixture writes immutable ledger records; run only on a separately verified disposable target.
const enabled = process.env.PIKO_ALLOW_DEV_WRITE === PROJECT_REF && process.env.PIKO_OPERATIONAL_TEST_APPROVAL === PROJECT_REF && Boolean(process.env.DATABASE_URL);
async function call(db, actor, functionName, args) {
  await db.query('begin');
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[actor]);
    await db.query('set local role authenticated');
    const result = await db.query(`select public.${functionName}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args);
    await db.query('commit');
    return result.rows[0].result;
  } catch(error) { await db.query('rollback'); throw error; }
}

test('Management reference price is audited and hidden from Barista and Purchaser',{skip:!enabled},async()=>{
  const db=new pg.Client(validateTarget(process.env)); await db.connect();
  try {
    const roles=Object.fromEntries((await db.query("select role,user_id from piko_private.app_users where display_name='Dev '||role and is_active")).rows.map(x=>[x.role,x.user_id]));
    const category=await call(db,roles.management,'piko_save_category',[null,'Cost test '+randomUUID(),true]);
    const item=await call(db,roles.management,'piko_save_item',[null,category,'T-'+randomUUID(),'Reference only','pcs','0',true,'17000']);
    const management=await call(db,roles.management,'piko_stock',[]);
    const barista=await call(db,roles.barista,'piko_stock',[]);
    const purchaser=await call(db,roles.purchaser,'piko_stock',[]);
    assert.equal(management.find(x=>x.id===item).reference_price_idr,'17000');
    assert.equal(Object.hasOwn(barista.find(x=>x.id===item),'reference_price_idr'),false);
    assert.equal(Object.hasOwn(purchaser.find(x=>x.id===item),'reference_price_idr'),false);
    await assert.rejects(call(db,roles.barista,'piko_save_item',[item,category,'T-'+randomUUID(),'Reference only','pcs','0',true,'1']),{code:'42501'});
    assert.equal((await db.query("select count(*)::int n from piko_private.audit_events where entity_id=$1 and action='ITEM_REFERENCE_PRICE_CHANGED'",[item])).rows[0].n,1);
  } finally { await db.end(); }
});

test('costed and unknown opening use separate valuation without reference price fallback',{skip:!enabled},async()=>{
  const db=new pg.Client(validateTarget(process.env)); await db.connect();
  try {
    const roles=Object.fromEntries((await db.query("select role,user_id from piko_private.app_users where display_name='Dev '||role and is_active")).rows.map(x=>[x.role,x.user_id]));
    const category=await call(db,roles.management,'piko_save_category',[null,'Opening cost '+randomUUID(),true]);
    for(const [qty,actual,expectedValue,complete] of [['2','11.4','22.800000000000000000',true],['1',null,null,false],['0','168000','0.000000000000000000',true]]) {
      const item=await call(db,roles.management,'piko_save_item',[null,category,'T-'+randomUUID(),'Opening cost item','pcs','0',true,'17000']);
      const key=randomUUID(),payload=[key,item,qty,'pcs',actual,actual===null?null:'invoice-test'];
      const posted=await call(db,roles.management,'piko_opening',payload);
      assert.deepEqual(await call(db,roles.management,'piko_opening',payload),posted);
      await assert.rejects(call(db,roles.management,'piko_opening',[key,item,qty,'pcs','12','invoice-test']),/IDEMPOTENCY_CONFLICT/);
      const balance=(await db.query('select qty_base::text,inventory_value::text,avg_cost::text,cost_is_complete from piko_private.stock_balances where item_id=$1',[item])).rows[0];
      assert.equal(balance.qty_base,qty+'.000000'); assert.equal(balance.inventory_value,expectedValue); assert.equal(balance.cost_is_complete,complete);
      assert.equal(balance.avg_cost,actual!==null&&qty!=='0'?'11.400000000000000000000000000000':null);
      assert.deepEqual((await db.query('select generation,cost_is_complete from piko_private.valuation_events where movement_id=$1 order by generation',[posted.movementId])).rows,[{generation:'1',cost_is_complete:false},{generation:'2',cost_is_complete:complete}]);
      assert.equal((await db.query("select count(*)::int n from piko_private.inventory_movements where item_id=$1 and movement_type='OPENING_BALANCE'",[item])).rows[0].n,1);
    }
  } finally { await db.end(); }
});
