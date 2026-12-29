BEGIN;
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('owner', 'staff');

-- CreateEnum
CREATE TYPE "FlockType" AS ENUM ('broiler', 'layer');

-- CreateEnum
CREATE TYPE "ItemCategory" AS ENUM ('feed', 'vitamin', 'medication', 'disinfectant', 'equipment');

-- CreateEnum
CREATE TYPE "BatchState" AS ENUM ('available', 'held');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('in', 'out', 'adjust_in', 'adjust_out', 'disposal');

-- CreateEnum
CREATE TYPE "AnalysisStatus" AS ENUM ('running', 'success', 'failed');

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'staff',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "flocks" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "breed_type" "FlockType" NOT NULL,
    "population" INTEGER NOT NULL,
    "hatch_date" DATE NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "flocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "contact" VARCHAR(200) NOT NULL,
    "address" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items" (
    "id" SERIAL NOT NULL,
    "supplier_id" INTEGER,
    "name" VARCHAR(150) NOT NULL,
    "category" "ItemCategory" NOT NULL,
    "unit" VARCHAR(20) NOT NULL,
    "min_stock_alert" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "price_per_unit" DECIMAL(18,2),
    "lead_time_days" INTEGER,
    "expiry_required" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batches" (
    "id" SERIAL NOT NULL,
    "item_id" INTEGER NOT NULL,
    "batch_code" VARCHAR(100) NOT NULL,
    "initial_qty" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "remaining_qty" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "arrival_date" DATE NOT NULL,
    "expiry_date" DATE,
    "state" "BatchState" NOT NULL DEFAULT 'available',

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" SERIAL NOT NULL,
    "batch_id" INTEGER NOT NULL,
    "flock_id" INTEGER,
    "user_id" INTEGER NOT NULL,
    "type" "MovementType" NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "notes" TEXT,
    "request_key" VARCHAR(100) NOT NULL,
    "movement_date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_rules" (
    "id" SERIAL NOT NULL,
    "flock_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "age_from_days" INTEGER NOT NULL,
    "age_to_days" INTEGER NOT NULL,
    "kg_per_bird_day" DECIMAL(10,5) NOT NULL,
    "source_note" TEXT NOT NULL,

    CONSTRAINT "feed_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_runs" (
    "id" SERIAL NOT NULL,
    "triggered_by_user_id" INTEGER NOT NULL,
    "status" "AnalysisStatus" NOT NULL DEFAULT 'running',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "input_snapshot" JSONB NOT NULL DEFAULT '{}',
    "ai_summary_log" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "analysis_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_plans" (
    "id" SERIAL NOT NULL,
    "run_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "suggested_qty" DECIMAL(14,3) NOT NULL,
    "adjusted_qty" DECIMAL(14,3),
    "estimated_cost" DECIMAL(18,2) NOT NULL,
    "supplier_snapshot" JSONB NOT NULL,
    "ai_reason" TEXT NOT NULL,
    "status" "PlanStatus" NOT NULL DEFAULT 'pending',
    "decision_notes" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "decided_by_user_id" INTEGER,

    CONSTRAINT "purchase_plans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "items_supplier_id_idx" ON "items"("supplier_id");

-- CreateIndex
CREATE INDEX "items_category_idx" ON "items"("category");

-- CreateIndex
CREATE INDEX "batches_item_id_expiry_date_arrival_date_idx" ON "batches"("item_id", "expiry_date", "arrival_date");

-- CreateIndex
CREATE UNIQUE INDEX "batches_item_id_batch_code_key" ON "batches"("item_id", "batch_code");

-- CreateIndex
CREATE INDEX "stock_movements_batch_id_movement_date_idx" ON "stock_movements"("batch_id", "movement_date");

-- CreateIndex
CREATE INDEX "stock_movements_flock_id_movement_date_idx" ON "stock_movements"("flock_id", "movement_date");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_request_key_batch_id_key" ON "stock_movements"("request_key", "batch_id");

-- CreateIndex
CREATE INDEX "feed_rules_flock_id_item_id_age_from_days_idx" ON "feed_rules"("flock_id", "item_id", "age_from_days");

-- CreateIndex
CREATE INDEX "analysis_runs_started_at_idx" ON "analysis_runs"("started_at");

-- CreateIndex
CREATE INDEX "purchase_plans_run_id_idx" ON "purchase_plans"("run_id");

-- CreateIndex
CREATE INDEX "purchase_plans_item_id_status_idx" ON "purchase_plans"("item_id", "status");

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_flock_id_fkey" FOREIGN KEY ("flock_id") REFERENCES "flocks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_rules" ADD CONSTRAINT "feed_rules_flock_id_fkey" FOREIGN KEY ("flock_id") REFERENCES "flocks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_rules" ADD CONSTRAINT "feed_rules_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_triggered_by_user_id_fkey" FOREIGN KEY ("triggered_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_plans" ADD CONSTRAINT "purchase_plans_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "analysis_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_plans" ADD CONSTRAINT "purchase_plans_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_plans" ADD CONSTRAINT "purchase_plans_decided_by_user_id_fkey" FOREIGN KEY ("decided_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- PostgreSQL integrity rules beyond Prisma schema.
ALTER TABLE users ADD CONSTRAINT users_email_normalized CHECK (email = lower(btrim(email)) AND length(email)>0);
ALTER TABLE flocks ADD CONSTRAINT flocks_population_nonnegative CHECK (population >= 0);
ALTER TABLE items ADD CONSTRAINT items_nonnegative CHECK (min_stock_alert >= 0 AND (price_per_unit IS NULL OR price_per_unit >= 0) AND (lead_time_days IS NULL OR lead_time_days >= 0));
ALTER TABLE batches ADD CONSTRAINT batches_quantities_nonnegative CHECK (initial_qty >= 0 AND remaining_qty >= 0),
 ADD CONSTRAINT batches_date_order CHECK (expiry_date IS NULL OR expiry_date >= arrival_date);
ALTER TABLE stock_movements ADD CONSTRAINT movement_positive CHECK (quantity > 0 AND length(btrim(request_key))>0),
 ADD CONSTRAINT correction_reason CHECK (type NOT IN ('adjust_in','adjust_out','disposal') OR length(btrim(coalesce(notes,'')))>0);
ALTER TABLE feed_rules ADD CONSTRAINT feed_rule_range CHECK (age_from_days >= 0 AND age_to_days >= age_from_days AND kg_per_bird_day > 0 AND length(btrim(source_note))>0);
ALTER TABLE purchase_plans ADD CONSTRAINT plan_quantities_cost CHECK (suggested_qty > 0 AND (adjusted_qty IS NULL OR adjusted_qty > 0) AND estimated_cost >= 0),
 ADD CONSTRAINT plan_decision_consistency CHECK ((status='pending' AND decided_by_user_id IS NULL AND decided_at IS NULL) OR (status IN ('approved','rejected') AND decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL));

-- Serialize rule updates per item and reject overlapping age ranges.
CREATE FUNCTION validate_feed_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM items WHERE id=NEW.item_id AND category='feed' AND unit='kg' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Feed rule requires a feed item with kg unit'; END IF;
  IF EXISTS (SELECT 1 FROM feed_rules WHERE flock_id=NEW.flock_id AND item_id=NEW.item_id AND id<>NEW.id AND age_from_days<=NEW.age_to_days AND age_to_days>=NEW.age_from_days)
  THEN RAISE EXCEPTION 'Overlapping feed rule'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER feed_rule_guard BEFORE INSERT OR UPDATE ON feed_rules FOR EACH ROW EXECUTE FUNCTION validate_feed_rule();

-- New batches start at zero. Balance changes are generated from immutable movement rows.
CREATE FUNCTION validate_batch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP='INSERT' AND (NEW.initial_qty<>0 OR NEW.remaining_qty<>0)) OR
     (TG_OP='UPDATE' AND pg_trigger_depth()=1 AND (NEW.initial_qty<>OLD.initial_qty OR NEW.remaining_qty<>OLD.remaining_qty))
  THEN RAISE EXCEPTION 'Change balance through stock_movements only'; END IF;
  IF NEW.expiry_date IS NULL AND EXISTS(SELECT 1 FROM items WHERE id=NEW.item_id AND expiry_required)
  THEN RAISE EXCEPTION 'Expiry date required'; END IF;
  IF TG_OP='UPDATE' AND (NEW.item_id<>OLD.item_id OR NEW.batch_code<>OLD.batch_code) AND EXISTS(SELECT 1 FROM stock_movements WHERE batch_id=OLD.id)
  THEN RAISE EXCEPTION 'Batch identity cannot change after movement'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER batch_guard BEFORE INSERT OR UPDATE ON batches FOR EACH ROW EXECUTE FUNCTION validate_batch();

-- AFTER INSERT means ON CONFLICT DO NOTHING does not change the balance.
-- Serialize movements per item. API must use one transaction for a multi-batch request.
CREATE FUNCTION apply_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b batches%ROWTYPE; item_key int; delta numeric; usage_date date; expiry_needed boolean;
BEGIN
  SELECT item_id INTO item_key FROM batches WHERE id=NEW.batch_id;
  SELECT expiry_required INTO expiry_needed FROM items WHERE id=item_key FOR UPDATE;
  SELECT * INTO b FROM batches WHERE id=NEW.batch_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND is_active) THEN RAISE EXCEPTION 'Inactive user'; END IF;
  IF NEW.type IN ('adjust_in','adjust_out','disposal') AND NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND role='owner') THEN RAISE EXCEPTION 'Owner required for correction/disposal'; END IF;
  usage_date := (NEW.movement_date AT TIME ZONE 'Asia/Jakarta')::date;
  IF usage_date < b.arrival_date THEN RAISE EXCEPTION 'Movement predates arrival'; END IF;
  IF NEW.type='out' THEN
    IF b.state<>'available' OR (b.expiry_date IS NOT NULL AND b.expiry_date<usage_date) OR (expiry_needed AND b.expiry_date IS NULL)
    THEN RAISE EXCEPTION 'Batch is not usable'; END IF;
    IF EXISTS(SELECT 1 FROM batches x WHERE x.item_id=b.item_id AND x.id<>b.id AND x.remaining_qty>0 AND x.state='available' AND x.arrival_date<=usage_date AND (x.expiry_date>=usage_date OR (x.expiry_date IS NULL AND NOT expiry_needed))
      AND ROW(coalesce(x.expiry_date,'infinity'::date),x.arrival_date,x.id)<ROW(coalesce(b.expiry_date,'infinity'::date),b.arrival_date,b.id))
    THEN RAISE EXCEPTION 'FEFO: consume earlier batch first'; END IF;
  END IF;
  delta := CASE WHEN NEW.type IN ('in','adjust_in') THEN NEW.quantity ELSE -NEW.quantity END;
  IF b.remaining_qty+delta<0 THEN RAISE EXCEPTION 'Insufficient batch stock'; END IF;
  UPDATE batches SET remaining_qty=remaining_qty+delta, initial_qty=initial_qty+CASE WHEN NEW.type='in' THEN NEW.quantity ELSE 0 END WHERE id=b.id;
  RETURN NEW;
END $$;
CREATE TRIGGER movement_apply AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION apply_movement();
CREATE FUNCTION reject_movement_edit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Stock movements are immutable; use correction'; END $$;
CREATE TRIGGER movement_immutable BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION reject_movement_edit();

-- Owner-only decisions; pending notes/amount can be adjusted. No automatic stock mutation.
CREATE FUNCTION validate_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND OLD.status<>'pending' THEN RAISE EXCEPTION 'Decision is final'; END IF;
  IF NEW.status<>'pending' AND NOT EXISTS (SELECT 1 FROM users WHERE id=NEW.decided_by_user_id AND role='owner' AND is_active)
  THEN RAISE EXCEPTION 'Active owner required'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_plan_guard BEFORE INSERT OR UPDATE ON purchase_plans FOR EACH ROW EXECUTE FUNCTION validate_plan();

COMMIT;
