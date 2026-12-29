-- Synthetic fixture only. Run via seed.mjs on an empty, dedicated demo DB.
-- No AI results or actual logins are fabricated. The backend will write them on actual execution.
DO $$
DECLARE
  d date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  farm uuid; owner_id uuid; op_id uuid;
  flock_a uuid; flock_b uuid;
  feed_a uuid; feed_b uuid; vitamin uuid; med uuid; equipment uuid;
  hist uuid; old_batch uuid; near_batch uuid; fresh_batch uuid; other_batch uuid;
  supplier_a uuid; supplier_b uuid; m uuid; k text; n integer;
  qty numeric; bid uuid;
BEGIN
  LOCK TABLE farms IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS(SELECT 1 FROM farms) THEN RAISE EXCEPTION 'Seed requires an empty database; existing data is unchanged'; END IF;
  IF nullif(current_setting('farmstock.demo_owner_hash',true),'') IS NULL OR
     nullif(current_setting('farmstock.demo_operator_hash',true),'') IS NULL THEN
    RAISE EXCEPTION 'Use npm run db:seed (password hashes supplied by runner)';
  END IF;
  INSERT INTO farms(name,updated_at) VALUES('Demo FarmStock',now()) RETURNING id INTO farm;
  INSERT INTO users(farm_id,name,email,password_hash,role,updated_at)
  VALUES(farm,'Owner Demo','owner@farmstock.example',current_setting('farmstock.demo_owner_hash'),'OWNER',now()) RETURNING id INTO owner_id;
  INSERT INTO users(farm_id,name,email,password_hash,role,updated_at)
  VALUES(farm,'Operator Demo','operator@farmstock.example',current_setting('farmstock.demo_operator_hash'),'OPERATOR',now()) RETURNING id INTO op_id;
  INSERT INTO flocks(farm_id,name,type,hatch_date,active_population,updated_at)
  VALUES(farm,'Kandang A','BROILER',d-21,2000,now()) RETURNING id INTO flock_a;
  INSERT INTO flocks(farm_id,name,type,hatch_date,active_population,updated_at)
  VALUES(farm,'Kandang B','LAYER',d-160,1000,now()) RETURNING id INTO flock_b;

  INSERT INTO items(farm_id,sku,name,category,base_unit,expiry_required,min_stock,updated_at)
  VALUES(farm,'FEED-DEMO-A','Pakan Broiler','FEED','kg',true,400,now()) RETURNING id INTO feed_a;
  INSERT INTO items(farm_id,sku,name,category,base_unit,expiry_required,min_stock,updated_at)
  VALUES(farm,'FEED-DEMO-B','Pakan Petelur','FEED','kg',true,100,now()) RETURNING id INTO feed_b;
  INSERT INTO items(farm_id,sku,name,category,base_unit,expiry_required,min_stock,updated_at)
  VALUES(farm,'VIT-DEMO','Vitamin Unggas','VITAMIN','ml',true,500,now()) RETURNING id INTO vitamin;
  INSERT INTO items(farm_id,sku,name,category,base_unit,expiry_required,min_stock,updated_at)
  VALUES(farm,'MED-DEMO','Obat Ternak Demo','MEDICINE','pcs',true,5,now()) RETURNING id INTO med;
  INSERT INTO items(farm_id,sku,name,category,base_unit,expiry_required,min_stock,updated_at)
  VALUES(farm,'EQ-DEMO','Sarung Tangan','EQUIPMENT','pcs',false,10,now()) RETURNING id INTO equipment;

  INSERT INTO feed_rules(flock_id,item_id,age_from_days,age_to_days,kg_per_bird_day,source_note,verified_by,verified_at,updated_at)
  VALUES(flock_a,feed_a,15,35,0.10000,'Data sintetis untuk uji sistem; bukan anjuran nutrisi',owner_id,now(),now()),
        (flock_b,feed_b,150,200,0.09000,'Data sintetis untuk uji sistem; bukan anjuran nutrisi',owner_id,now(),now());

  -- Build the 7-day history first from a separate lot with initial IN of 1400.
  INSERT INTO batches(item_id,batch_code,received_date,expiry_date,updated_at)
  VALUES(feed_a,'A-HISTORY',d-9,d+10,now()) RETURNING id INTO hist;
  k='seed-history-in';
  INSERT INTO movement_requests(farm_id,request_key,payload_hash) VALUES(farm,k,encode(sha256(convert_to(k,'UTF8')),'hex'));
  INSERT INTO stock_movements(farm_id,batch_id,type,qty,request_key,actor_id,occurred_at)
  VALUES(farm,hist,'IN',1400,k,op_id,((d-9)+time '08:00') AT TIME ZONE 'Asia/Jakarta') RETURNING id INTO m;
  UPDATE movement_requests SET result_json=jsonb_build_object('movementId',m) WHERE farm_id=farm AND request_key=k;
  FOR n IN REVERSE 7..1 LOOP
    k='seed-history-out-'||n;
    INSERT INTO movement_requests(farm_id,request_key,payload_hash) VALUES(farm,k,encode(sha256(convert_to(k,'UTF8')),'hex'));
    INSERT INTO stock_movements(farm_id,batch_id,flock_id,type,qty,request_key,actor_id,occurred_at)
    VALUES(farm,hist,flock_a,'OUT',200,k,op_id,((d-n)+time '08:00') AT TIME ZONE 'Asia/Jakarta') RETURNING id INTO m;
    UPDATE movement_requests SET result_json=jsonb_build_object('movementId',m) WHERE farm_id=farm AND request_key=k;
    INSERT INTO usage_day_checks(farm_id,item_id,usage_date,confirmed_by,note)
    VALUES(farm,feed_a,d-n,op_id,'Riwayat sintetis 200 kg; hari lengkap');
  END LOOP;

  INSERT INTO batches(item_id,batch_code,received_date,expiry_date,updated_at)
  VALUES(feed_a,'A-OLD',d-3,d-1,now()) RETURNING id INTO old_batch;
  INSERT INTO batches(item_id,batch_code,received_date,expiry_date,updated_at)
  VALUES(feed_a,'A-NEAR',d-1,d+1,now()) RETURNING id INTO near_batch;
  INSERT INTO batches(item_id,batch_code,received_date,expiry_date,updated_at)
  VALUES(feed_a,'A-FRESH',d-1,d+30,now()) RETURNING id INTO fresh_batch;

  -- Insert seven actual stock receipt events, not prefilled balance values.
  INSERT INTO batches(item_id,batch_code,received_date,expiry_date,updated_at)
  VALUES(feed_b,'L-FRESH',d-1,d+45,now()),(vitamin,'V-DEMO',d-1,d+90,now()),
        (med,'M-DEMO',d-1,d+60,now()),(equipment,'E-DEMO',d-1,NULL,now());
  FOR bid,qty IN
    SELECT id, CASE batch_code WHEN 'A-OLD' THEN 80 WHEN 'A-NEAR' THEN 300 WHEN 'A-FRESH' THEN 200
    WHEN 'L-FRESH' THEN 500 WHEN 'V-DEMO' THEN 1000 WHEN 'M-DEMO' THEN 20 ELSE 50 END
    FROM batches WHERE id<>hist ORDER BY batch_code
  LOOP
    k='seed-in-'||bid::text;
    INSERT INTO movement_requests(farm_id,request_key,payload_hash) VALUES(farm,k,encode(sha256(convert_to(k,'UTF8')),'hex'));
    INSERT INTO stock_movements(farm_id,batch_id,type,qty,request_key,actor_id,occurred_at)
    SELECT farm,bid,'IN',qty,k,op_id,(received_date+time '08:00') AT TIME ZONE 'Asia/Jakarta' FROM batches WHERE id=bid RETURNING id INTO m;
    UPDATE movement_requests SET result_json=jsonb_build_object('movementId',m) WHERE farm_id=farm AND request_key=k;
  END LOOP;

  INSERT INTO suppliers(farm_id,name,updated_at) VALUES(farm,'Supplier Demo A',now()) RETURNING id INTO supplier_a;
  INSERT INTO suppliers(farm_id,name,updated_at) VALUES(farm,'Supplier Demo B',now()) RETURNING id INTO supplier_b;
  INSERT INTO supplier_offers(supplier_id,item_id,pack_size,pack_label,price_per_pack_idr,lead_time_days,verified_at,updated_at)
  VALUES(supplier_a,feed_a,50,'Karung 50 kg',300000,2,now(),now()),
        (supplier_b,feed_a,50,'Karung 50 kg',310000,1,now(),now()),
        (supplier_a,feed_b,50,'Karung 50 kg',280000,2,now(),now()),
        (supplier_b,vitamin,500,'Botol 500 ml',75000,1,now(),now()),
        (supplier_b,med,10,'Kotak 10 pcs',90000,1,now(),now()),
        (supplier_b,equipment,10,'Paket 10 pcs',25000,1,now(),now());
  INSERT INTO audit_logs(farm_id,actor_id,action,entity_type,entity_id,metadata)
  VALUES(farm,owner_id,'DEMO_SEED','farm',farm,'{"synthetic":true}');
END $$;
