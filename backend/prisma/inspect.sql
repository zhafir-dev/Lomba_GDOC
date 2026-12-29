-- Run selected queries in pgAdmin Query Tool after migration & seed.
SELECT * FROM v_item_stock ORDER BY sku;
SELECT * FROM v_batch_reconciliation ORDER BY batch_code;
SELECT b.batch_code,i.sku,b.balance_qty,b.received_date,b.expiry_date,b.state
FROM batches b JOIN items i ON i.id=b.item_id ORDER BY i.sku,b.expiry_date NULLS LAST,b.received_date;
SELECT i.sku, f.name AS flock, f.active_population, r.kg_per_bird_day,
       f.active_population*r.kg_per_bird_day AS daily_demand_kg
FROM feed_rules r JOIN flocks f ON f.id=r.flock_id JOIN items i ON i.id=r.item_id JOIN farms farm ON farm.id=i.farm_id
WHERE r.is_active AND f.is_active AND i.is_active AND (now() AT TIME ZONE farm.timezone)::date-f.hatch_date BETWEEN r.age_from_days AND r.age_to_days;
SELECT i.sku, b.batch_code, m.type, m.qty, m.occurred_at, u.name AS actor
FROM stock_movements m JOIN batches b ON b.id=m.batch_id JOIN items i ON i.id=b.item_id JOIN users u ON u.id=m.actor_id
ORDER BY m.occurred_at,m.id;
SELECT p.id,p.status,p.requested_packs,p.total_idr,p.created_at FROM purchase_plans p;
-- Never select or share password_hash/token_hash casually.
