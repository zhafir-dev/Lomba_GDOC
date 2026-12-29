import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL;
test('PostgreSQL — schema + demo fixture + constraints', async t => {
  if (!url) throw new Error('Set TEST_DATABASE_URL to a separate, empty migrated database ending _test.');
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const query = (s, p=[]) => c.query(s,p);
  const one = async (s,p=[]) => (await query(s,p)).rows[0];
  try {
    assert.match((await one('select current_database() name')).name, /_test$/);
    assert.equal((await one('select count(*)::int n from farms')).n,0,'Test DB must be empty');
    await query('BEGIN');
    const password = randomBytes(20).toString('hex');
    const hash = await bcrypt.hash(password, 12);
    await query("select set_config('farmstock.demo_owner_hash',$1,true),set_config('farmstock.demo_operator_hash',$1,true)",[hash]);
    await query(await readFile(new URL('../prisma/seed.sql',import.meta.url),'utf8'));

    async function rejected(fn, match) {
      await query('SAVEPOINT expected_failure');
      try { await assert.rejects(fn,match); }
      finally { await query('ROLLBACK TO SAVEPOINT expected_failure'); await query('RELEASE SAVEPOINT expected_failure'); }
    }
    const farm=(await one('select id from farms')).id;
    const owner=(await one("select id,password_hash from users where role='OWNER'"));
    const operator=(await one("select id from users where role='OPERATOR'")).id;
    const item=(await one("select id from items where sku='FEED-DEMO-A'")).id;
    const flock=(await one("select id from flocks where type='BROILER'")).id;
    const offer=(await one("select id from supplier_offers where item_id=$1 and lead_time_days=2",[item])).id;
    const batches=Object.fromEntries((await query('select id,batch_code from batches where item_id=$1',[item])).rows.map(b=>[b.batch_code,b.id]));
    const stock = ()=>one("select physical_qty,eligible_qty,expired_qty,near_expiry_qty from v_item_stock where item_id=$1",[item]);
    const counts = ()=>one("select count(*)::int n from stock_movements");
    const movement=async(batch,qty,type='OUT',key=randomBytes(8).toString('hex'))=>{
      await query('insert into movement_requests(farm_id,request_key,payload_hash) values($1,$2,$3)',[farm,key,createHash('sha256').update(key).digest('hex')]);
      return one("insert into stock_movements(farm_id,batch_id,flock_id,type,qty,request_key,actor_id,occurred_at) values($1,$2,$3,$4,$5,$6,$7,now()) returning id",[farm,batch,flock,type,qty,key,operator]);
    };

    await t.test('17 physical tables, password hash verifies, 7 days complete and balances reconcile', async()=>{
      assert.equal((await one("select count(*)::int n from information_schema.tables where table_schema='public' and table_type='BASE TABLE' and table_name<>'_prisma_migrations'")).n,17);
      assert.ok(await bcrypt.compare(password,owner.password_hash));
      assert.deepEqual(await stock(),{physical_qty:'580.000',eligible_qty:'500.000',expired_qty:'80.000',near_expiry_qty:'300.000'});
      assert.equal((await one('select count(*)::int n from usage_day_checks')).n,7);
      assert.equal((await one('select count(*)::int n from v_batch_reconciliation where not reconciled')).n,0);
      assert.equal((await one("select sum(qty)::text qty from stock_movements where type='OUT'")).qty,'1400.000');
      assert.equal((await one('select count(*)::int n from agent_tool_logs')).n,0);
    });
    await t.test('Reject duplicate seed and invalid rule/batch/offer values',async()=>{
      await rejected(()=>query('insert into batches(item_id,batch_code,received_date,updated_at) values($1,\'NO-EXPIRY\',current_date,now())',[item]),/Expiry date required/);
      await rejected(()=>query("insert into feed_rules(flock_id,item_id,age_from_days,age_to_days,kg_per_bird_day,source_note,verified_by,verified_at,updated_at) values($1,$2,20,30,0.1,'test',$3,now(),now())",[flock,item,owner.id]),/Overlapping/);
      await rejected(()=>query('update supplier_offers set lead_time_days=-1 where id=$1',[offer]),/supplier_offers_values_valid/);
      await rejected(async()=>query(await readFile(new URL('../prisma/seed.sql',import.meta.url),'utf8')),/empty database/);
    });
    await t.test('Expired, later FEFO, excessive and negative movements are rejected without stock change',async()=>{
      const before=await stock(); const n=await counts();
      await rejected(()=>movement(batches['A-OLD'],1),/held, expired/);
      await rejected(()=>movement(batches['A-FRESH'],1),/FEFO/);
      await rejected(()=>movement(batches['A-NEAR'],301),/Insufficient stock/);
      await rejected(()=>movement(batches['A-NEAR'],-1),/stock_movements_values_valid|positive/);
      await rejected(()=>query('update batches set balance_qty=999 where id=$1',[batches['A-NEAR']]),/Do not edit/);
      assert.deepEqual(await stock(),before); assert.deepEqual(await counts(),n);
    });
    await t.test('Ledger mutation, duplicate request and stock audit',async()=>{
      const m=await movement(batches['A-NEAR'],10,'OUT','test-once');
      assert.equal((await stock()).physical_qty,'570.000');
      await rejected(()=>movement(batches['A-NEAR'],10,'OUT','test-once'),/duplicate key/);
      await rejected(()=>query('delete from stock_movements where id=$1',[m.id]),/append-only/);
      assert.equal((await one("select count(*)::int n from audit_logs where entity_id=$1 and action='CREATE_STOCK_MOVEMENT'",[m.id])).n,1);
      assert.equal((await one('select count(*)::int n from v_batch_reconciliation where not reconciled')).n,0);
    });

    async function plan() {
      // Test-only deterministic fixture; does not pretend Gemini ran.
      const a=await one("insert into analysis_runs(farm_id,item_id,selected_offer_id,initiated_by,revision,as_of_date,coverage_days,status,inputs_snapshot,forecast,finished_at) select id,$2,$3,$4,revision,(now() at time zone timezone)::date,3,'READY','{}','{\"test_only\":true}',now() from farms where id=$1 returning id,revision",[farm,item,offer,operator]);
      return one("insert into purchase_plans(farm_id,analysis_run_id,item_id,offer_id,revision,recommended_packs,requested_packs,pack_size_snapshot,price_snapshot,lead_days_snapshot,total_idr,snapshot,created_by,updated_at) values($1,$2,$3,$4,$5,12,12,50,300000,2,3600000,'{\"test_only\":true}',$6,now()) returning id",[farm,a.id,item,offer,a.revision,operator]);
    }
    const decide=(id,actor,type,reason=null)=>query("insert into plan_decisions(purchase_plan_id,decided_by,decision,reason,snapshot) values($1,$2,$3,$4,'{\"test_only\":true}')",[id,actor,type,reason]);
    await t.test('Plan roles, active uniqueness, totals, approval without stock change',async()=>{
      const p=await plan();
      await rejected(()=>plan(),/duplicate key/);
      await rejected(()=>query('update purchase_plans set total_idr=1 where id=$1',[p.id]),/purchase_plans_values_valid/);
      await rejected(()=>decide(p.id,operator,'APPROVE'),/Only active owner/);
      await rejected(()=>decide(p.id,owner.id,'REJECT'),/plan_decisions_reason_valid/);
      await rejected(()=>query("update purchase_plans set status='APPROVED' where id=$1",[p.id]),/Insert a plan decision/);
      const before=await stock();
      await decide(p.id,owner.id,'APPROVE');
      assert.equal((await one('select status from purchase_plans where id=$1',[p.id])).status,'APPROVED');
      assert.deepEqual(await stock(),before);
      await rejected(()=>decide(p.id,owner.id,'APPROVE'),/duplicate key/);
      await decide(p.id,owner.id,'CLOSE');
    });
    await t.test('Revision invalidates pending plan; stale approval rejected',async()=>{
      const p=await plan();
      await movement(batches['A-FRESH'],50,'IN');
      assert.equal((await one('select status from purchase_plans where id=$1',[p.id])).status,'STALE');
      await rejected(()=>decide(p.id,owner.id,'APPROVE'),/stale\/non-pending/);
      await decide(p.id,owner.id,'CANCEL','Data changed');
      assert.equal((await one('select status from purchase_plans where id=$1',[p.id])).status,'CANCELLED');
    });

  } finally {
    await query('ROLLBACK').catch(()=>{});
    await c.end();
  }
});
