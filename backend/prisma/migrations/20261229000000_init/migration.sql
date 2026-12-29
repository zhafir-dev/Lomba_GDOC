-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('OWNER', 'OPERATOR');

-- CreateEnum
CREATE TYPE "FlockType" AS ENUM ('BROILER', 'LAYER');

-- CreateEnum
CREATE TYPE "ItemCategory" AS ENUM ('FEED', 'VITAMIN', 'MEDICINE', 'EQUIPMENT');

-- CreateEnum
CREATE TYPE "BatchState" AS ENUM ('AVAILABLE', 'HELD');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('IN', 'OUT', 'ADJUST_IN', 'ADJUST_OUT', 'DISPOSAL');

-- CreateEnum
CREATE TYPE "AnalysisStatus" AS ENUM ('RUNNING', 'READY', 'NO_REORDER', 'NEEDS_CONFIRMATION', 'FAILED');

-- CreateEnum
CREATE TYPE "ToolStatus" AS ENUM ('OK', 'ERROR');

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('PENDING_APPROVAL', 'STALE', 'APPROVED', 'REJECTED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "DecisionType" AS ENUM ('APPROVE', 'REJECT', 'CANCEL', 'CLOSE');

-- CreateTable
CREATE TABLE "farms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(150) NOT NULL,
    "timezone" VARCHAR(60) NOT NULL DEFAULT 'Asia/Jakarta',
    "near_expiry_days" INTEGER NOT NULL DEFAULT 7,
    "default_coverage_days" INTEGER NOT NULL DEFAULT 3,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "farms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'OPERATOR',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "flocks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "type" "FlockType" NOT NULL,
    "hatch_date" DATE NOT NULL,
    "active_population" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "flocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "sku" VARCHAR(80) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "category" "ItemCategory" NOT NULL,
    "base_unit" VARCHAR(20) NOT NULL,
    "expiry_required" BOOLEAN NOT NULL DEFAULT false,
    "min_stock" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "flock_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "age_from_days" INTEGER NOT NULL,
    "age_to_days" INTEGER NOT NULL,
    "kg_per_bird_day" DECIMAL(10,5) NOT NULL,
    "source_note" TEXT NOT NULL,
    "verified_by" UUID NOT NULL,
    "verified_at" TIMESTAMPTZ(3) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "feed_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "item_id" UUID NOT NULL,
    "batch_code" VARCHAR(100) NOT NULL,
    "received_date" DATE NOT NULL,
    "expiry_date" DATE,
    "state" "BatchState" NOT NULL DEFAULT 'AVAILABLE',
    "balance_qty" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movement_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "request_key" VARCHAR(100) NOT NULL,
    "payload_hash" VARCHAR(128) NOT NULL,
    "result_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movement_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "flock_id" UUID,
    "type" "MovementType" NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "reason" TEXT,
    "related_movement_id" UUID,
    "request_key" VARCHAR(100) NOT NULL,
    "actor_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_day_checks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "usage_date" DATE NOT NULL,
    "confirmed_by" UUID NOT NULL,
    "confirmed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "usage_day_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "contact_note" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_offers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "supplier_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "pack_size" DECIMAL(14,3) NOT NULL,
    "pack_label" VARCHAR(80) NOT NULL,
    "price_per_pack_idr" DECIMAL(18,0) NOT NULL,
    "lead_time_days" INTEGER NOT NULL,
    "verified_at" TIMESTAMPTZ(3) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "supplier_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "requested_offer_id" UUID,
    "selected_offer_id" UUID,
    "initiated_by" UUID NOT NULL,
    "revision" BIGINT NOT NULL,
    "as_of_date" DATE NOT NULL,
    "coverage_days" INTEGER NOT NULL,
    "status" "AnalysisStatus" NOT NULL DEFAULT 'RUNNING',
    "inputs_snapshot" JSONB NOT NULL,
    "forecast" JSONB,
    "model_summary" JSONB,
    "model_id" VARCHAR(150),
    "error_code" VARCHAR(100),
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "analysis_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_tool_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "analysis_run_id" UUID NOT NULL,
    "tool_name" VARCHAR(100) NOT NULL,
    "args" JSONB NOT NULL,
    "result_summary" JSONB NOT NULL,
    "status" "ToolStatus" NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_tool_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_plans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "analysis_run_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "revision" BIGINT NOT NULL,
    "status" "PlanStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "recommended_packs" INTEGER NOT NULL,
    "requested_packs" INTEGER NOT NULL,
    "pack_size_snapshot" DECIMAL(14,3) NOT NULL,
    "price_snapshot" DECIMAL(18,0) NOT NULL,
    "lead_days_snapshot" INTEGER NOT NULL,
    "total_idr" DECIMAL(18,0) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "edit_reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_decisions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchase_plan_id" UUID NOT NULL,
    "decided_by" UUID NOT NULL,
    "decision" "DecisionType" NOT NULL,
    "reason" TEXT,
    "snapshot" JSONB NOT NULL,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "actor_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "entity_type" VARCHAR(100) NOT NULL,
    "entity_id" UUID NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_farm_id_idx" ON "users"("farm_id");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_expires_at_idx" ON "sessions"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "flocks_farm_id_is_active_idx" ON "flocks"("farm_id", "is_active");

-- CreateIndex
CREATE INDEX "items_farm_id_category_idx" ON "items"("farm_id", "category");

-- CreateIndex
CREATE UNIQUE INDEX "items_farm_id_sku_key" ON "items"("farm_id", "sku");

-- CreateIndex
CREATE INDEX "feed_rules_flock_id_item_id_is_active_idx" ON "feed_rules"("flock_id", "item_id", "is_active");

-- CreateIndex
CREATE INDEX "feed_rules_item_id_idx" ON "feed_rules"("item_id");

-- CreateIndex
CREATE INDEX "feed_rules_verified_by_idx" ON "feed_rules"("verified_by");

-- CreateIndex
CREATE INDEX "batches_item_id_expiry_date_received_date_idx" ON "batches"("item_id", "expiry_date", "received_date");

-- CreateIndex
CREATE UNIQUE INDEX "batches_item_id_batch_code_key" ON "batches"("item_id", "batch_code");

-- CreateIndex
CREATE UNIQUE INDEX "movement_requests_farm_id_request_key_key" ON "movement_requests"("farm_id", "request_key");

-- CreateIndex
CREATE INDEX "stock_movements_batch_id_occurred_at_idx" ON "stock_movements"("batch_id", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movements_flock_id_occurred_at_idx" ON "stock_movements"("flock_id", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movements_actor_id_idx" ON "stock_movements"("actor_id");

-- CreateIndex
CREATE INDEX "stock_movements_farm_id_occurred_at_idx" ON "stock_movements"("farm_id", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movements_related_movement_id_idx" ON "stock_movements"("related_movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_farm_id_request_key_batch_id_key" ON "stock_movements"("farm_id", "request_key", "batch_id");

-- CreateIndex
CREATE INDEX "usage_day_checks_farm_id_usage_date_idx" ON "usage_day_checks"("farm_id", "usage_date");

-- CreateIndex
CREATE INDEX "usage_day_checks_confirmed_by_idx" ON "usage_day_checks"("confirmed_by");

-- CreateIndex
CREATE UNIQUE INDEX "usage_day_checks_item_id_usage_date_key" ON "usage_day_checks"("item_id", "usage_date");

-- CreateIndex
CREATE INDEX "suppliers_farm_id_active_idx" ON "suppliers"("farm_id", "active");

-- CreateIndex
CREATE INDEX "supplier_offers_supplier_id_item_id_idx" ON "supplier_offers"("supplier_id", "item_id");

-- CreateIndex
CREATE INDEX "supplier_offers_item_id_is_active_idx" ON "supplier_offers"("item_id", "is_active");

-- CreateIndex
CREATE INDEX "analysis_runs_farm_id_item_id_started_at_idx" ON "analysis_runs"("farm_id", "item_id", "started_at");

-- CreateIndex
CREATE INDEX "analysis_runs_farm_id_status_idx" ON "analysis_runs"("farm_id", "status");

-- CreateIndex
CREATE INDEX "analysis_runs_initiated_by_idx" ON "analysis_runs"("initiated_by");

-- CreateIndex
CREATE INDEX "analysis_runs_requested_offer_id_idx" ON "analysis_runs"("requested_offer_id");

-- CreateIndex
CREATE INDEX "analysis_runs_selected_offer_id_idx" ON "analysis_runs"("selected_offer_id");

-- CreateIndex
CREATE INDEX "agent_tool_logs_analysis_run_id_created_at_idx" ON "agent_tool_logs"("analysis_run_id", "created_at");

-- CreateIndex
CREATE INDEX "purchase_plans_farm_id_status_idx" ON "purchase_plans"("farm_id", "status");

-- CreateIndex
CREATE INDEX "purchase_plans_item_id_created_at_idx" ON "purchase_plans"("item_id", "created_at");

-- CreateIndex
CREATE INDEX "purchase_plans_analysis_run_id_idx" ON "purchase_plans"("analysis_run_id");

-- CreateIndex
CREATE INDEX "purchase_plans_offer_id_idx" ON "purchase_plans"("offer_id");

-- CreateIndex
CREATE INDEX "purchase_plans_created_by_idx" ON "purchase_plans"("created_by");

-- CreateIndex
CREATE INDEX "plan_decisions_decided_by_idx" ON "plan_decisions"("decided_by");

-- CreateIndex
CREATE UNIQUE INDEX "plan_decisions_purchase_plan_id_decision_key" ON "plan_decisions"("purchase_plan_id", "decision");

-- CreateIndex
CREATE INDEX "audit_logs_farm_id_created_at_idx" ON "audit_logs"("farm_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs"("actor_id");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "flocks" ADD CONSTRAINT "flocks_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "feed_rules" ADD CONSTRAINT "feed_rules_flock_id_fkey" FOREIGN KEY ("flock_id") REFERENCES "flocks"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "feed_rules" ADD CONSTRAINT "feed_rules_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "feed_rules" ADD CONSTRAINT "feed_rules_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "movement_requests" ADD CONSTRAINT "movement_requests_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_flock_id_fkey" FOREIGN KEY ("flock_id") REFERENCES "flocks"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_farm_id_request_key_fkey" FOREIGN KEY ("farm_id", "request_key") REFERENCES "movement_requests"("farm_id", "request_key") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_related_movement_id_fkey" FOREIGN KEY ("related_movement_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "usage_day_checks" ADD CONSTRAINT "usage_day_checks_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "usage_day_checks" ADD CONSTRAINT "usage_day_checks_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "usage_day_checks" ADD CONSTRAINT "usage_day_checks_confirmed_by_fkey" FOREIGN KEY ("confirmed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "supplier_offers" ADD CONSTRAINT "supplier_offers_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "supplier_offers" ADD CONSTRAINT "supplier_offers_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_requested_offer_id_fkey" FOREIGN KEY ("requested_offer_id") REFERENCES "supplier_offers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_selected_offer_id_fkey" FOREIGN KEY ("selected_offer_id") REFERENCES "supplier_offers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_initiated_by_fkey" FOREIGN KEY ("initiated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "agent_tool_logs" ADD CONSTRAINT "agent_tool_logs_analysis_run_id_fkey" FOREIGN KEY ("analysis_run_id") REFERENCES "analysis_runs"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_plans" ADD CONSTRAINT "purchase_plans_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_plans" ADD CONSTRAINT "purchase_plans_analysis_run_id_fkey" FOREIGN KEY ("analysis_run_id") REFERENCES "analysis_runs"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_plans" ADD CONSTRAINT "purchase_plans_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_plans" ADD CONSTRAINT "purchase_plans_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "supplier_offers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_plans" ADD CONSTRAINT "purchase_plans_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "plan_decisions" ADD CONSTRAINT "plan_decisions_purchase_plan_id_fkey" FOREIGN KEY ("purchase_plan_id") REFERENCES "purchase_plans"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "plan_decisions" ADD CONSTRAINT "plan_decisions_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- ===== FarmStock business integrity (custom SQL; preserve in migrations) =====
ALTER TABLE farms ADD CONSTRAINT farms_settings_valid CHECK (
  length(trim(name)) > 0 AND timezone = 'Asia/Jakarta' AND
  near_expiry_days BETWEEN 0 AND 365 AND default_coverage_days BETWEEN 1 AND 14 AND revision >= 0
);
ALTER TABLE users ADD CONSTRAINT users_email_normalized CHECK (email = lower(trim(email)) AND length(email) > 0);
ALTER TABLE sessions ADD CONSTRAINT sessions_times_valid CHECK (expires_at > created_at AND (revoked_at IS NULL OR revoked_at >= created_at));
ALTER TABLE flocks ADD CONSTRAINT flocks_population_valid CHECK (active_population >= 0);
ALTER TABLE items ADD CONSTRAINT items_values_valid CHECK (min_stock >= 0 AND length(trim(base_unit)) > 0 AND (category <> 'FEED' OR base_unit = 'kg'));
ALTER TABLE feed_rules ADD CONSTRAINT feed_rules_values_valid CHECK (age_from_days >= 0 AND age_to_days >= age_from_days AND kg_per_bird_day > 0 AND length(trim(source_note)) > 0);
ALTER TABLE batches ADD CONSTRAINT batches_values_valid CHECK (balance_qty >= 0 AND (expiry_date IS NULL OR expiry_date >= received_date));
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_values_valid CHECK (qty > 0 AND (
  type NOT IN ('ADJUST_IN','ADJUST_OUT','DISPOSAL') OR coalesce(length(trim(reason)),0) > 0
));
ALTER TABLE supplier_offers ADD CONSTRAINT supplier_offers_values_valid CHECK (pack_size > 0 AND price_per_pack_idr >= 0 AND lead_time_days BETWEEN 0 AND 30);
ALTER TABLE analysis_runs ADD CONSTRAINT analysis_runs_values_valid CHECK (revision >= 0 AND coverage_days BETWEEN 1 AND 14 AND (finished_at IS NULL OR finished_at >= started_at));
ALTER TABLE agent_tool_logs ADD CONSTRAINT agent_tool_logs_duration_valid CHECK (duration_ms >= 0);
ALTER TABLE purchase_plans ADD CONSTRAINT purchase_plans_values_valid CHECK (
  revision >= 0 AND recommended_packs > 0 AND requested_packs > 0 AND pack_size_snapshot > 0 AND price_snapshot >= 0
  AND lead_days_snapshot BETWEEN 0 AND 30 AND total_idr = requested_packs * price_snapshot
  AND (requested_packs = recommended_packs OR coalesce(length(trim(edit_reason)),0) > 0)
);
ALTER TABLE plan_decisions ADD CONSTRAINT plan_decisions_reason_valid CHECK (decision NOT IN ('REJECT','CANCEL') OR coalesce(length(trim(reason)),0) > 0);

CREATE UNIQUE INDEX supplier_offers_one_active_per_pack ON supplier_offers(supplier_id,item_id,pack_size) WHERE is_active;
CREATE UNIQUE INDEX purchase_plans_one_active_per_item ON purchase_plans(farm_id,item_id) WHERE status IN ('PENDING_APPROVAL','APPROVED');
CREATE UNIQUE INDEX purchase_plans_one_active_per_run ON purchase_plans(analysis_run_id) WHERE status IN ('PENDING_APPROVAL','APPROVED');

-- Revision is maintained by this database, not by Prisma service code.
CREATE FUNCTION fs_bump_revision(fid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE farms SET revision=revision+1, updated_at=now() WHERE id=fid;
  -- A stock/master change conservatively invalidates all pending plans for this farm.
  UPDATE purchase_plans SET status='STALE', updated_at=now()
    WHERE farm_id=fid AND status='PENDING_APPROVAL';
END $$;

CREATE FUNCTION fs_farm_settings_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.timezone,NEW.near_expiry_days,NEW.default_coverage_days) IS DISTINCT FROM
     (OLD.timezone,OLD.near_expiry_days,OLD.default_coverage_days) THEN
    NEW.revision=OLD.revision+1;
    UPDATE purchase_plans SET status='STALE', updated_at=now()
      WHERE farm_id=NEW.id AND status='PENDING_APPROVAL';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER farms_settings_revision BEFORE UPDATE ON farms FOR EACH ROW EXECUTE FUNCTION fs_farm_settings_revision();

-- Keep farm ownership of existing master rows stable.
CREATE FUNCTION fs_fixed_field() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW)->TG_ARGV[0] IS DISTINCT FROM to_jsonb(OLD)->TG_ARGV[0] THEN
    RAISE EXCEPTION '% cannot be changed on %', TG_ARGV[0], TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER users_fixed_farm BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION fs_fixed_field('farm_id');
CREATE TRIGGER flocks_fixed_farm BEFORE UPDATE ON flocks FOR EACH ROW EXECUTE FUNCTION fs_fixed_field('farm_id');
CREATE TRIGGER items_fixed_farm BEFORE UPDATE ON items FOR EACH ROW EXECUTE FUNCTION fs_fixed_field('farm_id');
CREATE TRIGGER suppliers_fixed_farm BEFORE UPDATE ON suppliers FOR EACH ROW EXECUTE FUNCTION fs_fixed_field('farm_id');
CREATE TRIGGER batches_fixed_item BEFORE UPDATE ON batches FOR EACH ROW EXECUTE FUNCTION fs_fixed_field('item_id');
CREATE TRIGGER offers_fixed_item BEFORE UPDATE ON supplier_offers FOR EACH ROW EXECUTE FUNCTION fs_fixed_field('item_id');
CREATE TRIGGER offers_fixed_supplier BEFORE UPDATE ON supplier_offers FOR EACH ROW EXECUTE FUNCTION fs_fixed_field('supplier_id');

CREATE FUNCTION fs_master_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE fid uuid; rowdata jsonb;
BEGIN
  IF TG_OP='DELETE' THEN rowdata=to_jsonb(OLD); ELSE rowdata=to_jsonb(NEW); END IF;
  IF TG_TABLE_NAME IN ('batches','feed_rules','supplier_offers') THEN
    SELECT farm_id INTO fid FROM items WHERE id=(rowdata->>'item_id')::uuid;
  ELSE fid=(rowdata->>'farm_id')::uuid;
  END IF;
  PERFORM fs_bump_revision(fid);
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER flocks_revision AFTER INSERT OR UPDATE OR DELETE ON flocks FOR EACH ROW EXECUTE FUNCTION fs_master_revision();
CREATE TRIGGER items_revision AFTER INSERT OR UPDATE OR DELETE ON items FOR EACH ROW EXECUTE FUNCTION fs_master_revision();
CREATE TRIGGER suppliers_revision AFTER INSERT OR UPDATE OR DELETE ON suppliers FOR EACH ROW EXECUTE FUNCTION fs_master_revision();
CREATE TRIGGER batches_revision AFTER INSERT OR UPDATE OR DELETE ON batches FOR EACH ROW EXECUTE FUNCTION fs_master_revision();
CREATE TRIGGER feed_rules_revision AFTER INSERT OR UPDATE OR DELETE ON feed_rules FOR EACH ROW EXECUTE FUNCTION fs_master_revision();
CREATE TRIGGER supplier_offers_revision AFTER INSERT OR UPDATE OR DELETE ON supplier_offers FOR EACH ROW EXECUTE FUNCTION fs_master_revision();

CREATE FUNCTION fs_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.base_unit,NEW.category) IS DISTINCT FROM (OLD.base_unit,OLD.category)
    AND (EXISTS (SELECT 1 FROM batches WHERE item_id=OLD.id) OR EXISTS (SELECT 1 FROM feed_rules WHERE item_id=OLD.id)
         OR EXISTS (SELECT 1 FROM supplier_offers WHERE item_id=OLD.id)) THEN
    RAISE EXCEPTION 'Unit/category cannot change after batch, rule or offer exists';
  END IF;
  IF NEW.expiry_required AND EXISTS(SELECT 1 FROM batches WHERE item_id=OLD.id AND expiry_date IS NULL) THEN
    RAISE EXCEPTION 'Existing batches require expiry dates first';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER items_guard BEFORE UPDATE ON items FOR EACH ROW EXECUTE FUNCTION fs_item_guard();

CREATE FUNCTION fs_batch_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE needed boolean;
BEGIN
  SELECT expiry_required INTO needed FROM items WHERE id=NEW.item_id;
  IF needed AND NEW.expiry_date IS NULL THEN RAISE EXCEPTION 'Expiry date required'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.balance_qty<>0 THEN RAISE EXCEPTION 'Create batch with zero balance; record IN movement'; END IF;
  ELSIF NEW.balance_qty IS DISTINCT FROM OLD.balance_qty AND pg_trigger_depth()<=1 THEN
    RAISE EXCEPTION 'Do not edit batch balance directly; record stock movement';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER batches_guard BEFORE INSERT OR UPDATE ON batches FOR EACH ROW EXECUTE FUNCTION fs_batch_guard();

CREATE FUNCTION fs_feed_rule_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE fid uuid;
BEGIN
  SELECT farm_id INTO fid FROM items WHERE id=NEW.item_id AND category='FEED' AND base_unit='kg';
  IF fid IS NULL OR NOT EXISTS(SELECT 1 FROM flocks WHERE id=NEW.flock_id AND farm_id=fid)
    OR NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.verified_by AND farm_id=fid AND is_active) THEN
    RAISE EXCEPTION 'Feed rule requires same-farm feed item, flock and active verifier';
  END IF;
  -- Serialize rule writes for a farm; use the same farm lock first in app transactions.
  PERFORM 1 FROM farms WHERE id=fid FOR UPDATE;
  IF NEW.is_active AND EXISTS(SELECT 1 FROM feed_rules r WHERE r.flock_id=NEW.flock_id AND r.item_id=NEW.item_id
     AND r.id<>NEW.id AND r.is_active AND r.age_from_days<=NEW.age_to_days AND r.age_to_days>=NEW.age_from_days) THEN
    RAISE EXCEPTION 'Overlapping active feed rule';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER feed_rules_guard BEFORE INSERT OR UPDATE ON feed_rules FOR EACH ROW EXECUTE FUNCTION fs_feed_rule_guard();

CREATE FUNCTION fs_offer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM items i JOIN suppliers s ON i.farm_id=s.farm_id WHERE i.id=NEW.item_id AND s.id=NEW.supplier_id) THEN
    RAISE EXCEPTION 'Supplier offer must reference same farm';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_offers_guard BEFORE INSERT OR UPDATE ON supplier_offers FOR EACH ROW EXECUTE FUNCTION fs_offer_guard();

CREATE FUNCTION fs_usage_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM items WHERE id=NEW.item_id AND farm_id=NEW.farm_id AND category='FEED')
    OR NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.confirmed_by AND farm_id=NEW.farm_id AND is_active) THEN
    RAISE EXCEPTION 'Usage check requires same-farm feed and active user';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER usage_checks_guard BEFORE INSERT OR UPDATE ON usage_day_checks FOR EACH ROW EXECUTE FUNCTION fs_usage_guard();

-- Ledger inserts alone update cached stock, revision, and invalidate day confirmations.
-- Any failure (including unique/foreign key violations) rolls back the entire statement.
CREATE FUNCTION fs_post_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b batches%ROWTYPE; i items%ROWTYPE; oper_date date; local_today date; tz text; delta numeric;
BEGIN
  SELECT timezone INTO tz FROM farms WHERE id=NEW.farm_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Farm not found'; END IF;
  SELECT * INTO b FROM batches WHERE id=NEW.batch_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Batch not found'; END IF;
  SELECT * INTO i FROM items WHERE id=b.item_id;
  IF i.farm_id<>NEW.farm_id OR NOT EXISTS (SELECT 1 FROM users WHERE id=NEW.actor_id AND farm_id=NEW.farm_id AND is_active) THEN
    RAISE EXCEPTION 'Movement batch/actor must belong to same farm';
  END IF;
  IF NEW.flock_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM flocks WHERE id=NEW.flock_id AND farm_id=NEW.farm_id) THEN
    RAISE EXCEPTION 'Flock belongs to another farm';
  END IF;
  IF NEW.related_movement_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM stock_movements WHERE id=NEW.related_movement_id AND farm_id=NEW.farm_id AND batch_id=NEW.batch_id) THEN
    RAISE EXCEPTION 'Related movement must refer to the same batch and farm';
  END IF;
  oper_date=(NEW.occurred_at AT TIME ZONE tz)::date;
  local_today=(now() AT TIME ZONE tz)::date;
  IF oper_date > local_today OR oper_date < b.received_date THEN RAISE EXCEPTION 'Invalid movement date'; END IF;
  IF NEW.qty<=0 THEN RAISE EXCEPTION 'Movement quantity must be positive'; END IF;
  IF NEW.type='OUT' THEN
    IF NOT i.is_active OR b.state='HELD' OR (b.expiry_date IS NOT NULL AND b.expiry_date<=greatest(oper_date,local_today)) THEN
      RAISE EXCEPTION 'Batch is held, expired, or item inactive';
    END IF;
    IF i.category='FEED' AND NEW.flock_id IS NULL THEN RAISE EXCEPTION 'Feed OUT requires flock'; END IF;
    -- Reject using a later eligible lot while an earlier eligible lot still has stock.
    IF EXISTS (SELECT 1 FROM batches x WHERE x.item_id=i.id AND x.id<>b.id AND x.balance_qty>0
      AND x.state='AVAILABLE' AND x.received_date<=oper_date
      AND (x.expiry_date IS NULL OR x.expiry_date>greatest(oper_date,local_today))
      AND (coalesce(x.expiry_date,'infinity'::date),x.received_date,x.id) < (coalesce(b.expiry_date,'infinity'::date),b.received_date,b.id)) THEN
      RAISE EXCEPTION 'Use eligible FEFO batch first';
    END IF;
  END IF;
  delta=CASE WHEN NEW.type IN ('IN','ADJUST_IN') THEN NEW.qty ELSE -NEW.qty END;
  IF b.balance_qty+delta<0 THEN RAISE EXCEPTION 'Insufficient stock'; END IF;
  UPDATE batches SET balance_qty=balance_qty+delta,updated_at=now() WHERE id=b.id;
  IF NEW.type='OUT' AND i.category='FEED' THEN
    DELETE FROM usage_day_checks WHERE item_id=i.id AND usage_date=oper_date;
  END IF;
  INSERT INTO audit_logs(farm_id,actor_id,action,entity_type,entity_id,metadata)
  VALUES(NEW.farm_id,NEW.actor_id,'CREATE_STOCK_MOVEMENT','stock_movement',NEW.id,
    jsonb_build_object('type',NEW.type,'qty',NEW.qty::text,'batchId',NEW.batch_id));
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movements_post AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION fs_post_movement();

CREATE FUNCTION fs_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER stock_movements_immutable BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION fs_immutable();
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION fs_immutable();
CREATE TRIGGER plan_decisions_immutable BEFORE UPDATE OR DELETE ON plan_decisions FOR EACH ROW EXECUTE FUNCTION fs_immutable();
CREATE TRIGGER agent_tool_logs_immutable BEFORE UPDATE OR DELETE ON agent_tool_logs FOR EACH ROW EXECUTE FUNCTION fs_immutable();

CREATE FUNCTION fs_analysis_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM items WHERE id=NEW.item_id AND farm_id=NEW.farm_id AND category='FEED')
    OR NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.initiated_by AND farm_id=NEW.farm_id AND is_active) THEN
    RAISE EXCEPTION 'Analysis requires same-farm feed item and active user';
  END IF;
  IF (NEW.requested_offer_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM supplier_offers WHERE id=NEW.requested_offer_id AND item_id=NEW.item_id))
    OR (NEW.selected_offer_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM supplier_offers WHERE id=NEW.selected_offer_id AND item_id=NEW.item_id)) THEN
    RAISE EXCEPTION 'Analysis offer does not match item';
  END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.status<>'RUNNING' THEN RAISE EXCEPTION 'Finished analysis is immutable'; END IF;
    IF (NEW.farm_id,NEW.item_id,NEW.initiated_by,NEW.revision,NEW.as_of_date,NEW.coverage_days,NEW.inputs_snapshot,NEW.started_at)
       IS DISTINCT FROM (OLD.farm_id,OLD.item_id,OLD.initiated_by,OLD.revision,OLD.as_of_date,OLD.coverage_days,OLD.inputs_snapshot,OLD.started_at)
    THEN RAISE EXCEPTION 'Analysis input snapshot is immutable'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER analysis_runs_guard BEFORE INSERT OR UPDATE ON analysis_runs FOR EACH ROW EXECUTE FUNCTION fs_analysis_guard();
CREATE TRIGGER analysis_runs_no_delete BEFORE DELETE ON analysis_runs FOR EACH ROW EXECUTE FUNCTION fs_immutable();

-- Create draft only from READY analysis using same revision/date and supplier snapshot.
-- The service must verify forecast/gaps before inserting a decision.
CREATE FUNCTION fs_plan_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a analysis_runs%ROWTYPE; f farms%ROWTYPE; o supplier_offers%ROWTYPE;
BEGIN
  SELECT * INTO a FROM analysis_runs WHERE id=NEW.analysis_run_id;
  SELECT * INTO f FROM farms WHERE id=NEW.farm_id FOR UPDATE;
  SELECT * INTO o FROM supplier_offers WHERE id=NEW.offer_id;
  IF a.farm_id IS DISTINCT FROM NEW.farm_id OR a.item_id IS DISTINCT FROM NEW.item_id OR o.item_id IS DISTINCT FROM NEW.item_id
    OR NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.created_by AND farm_id=NEW.farm_id) THEN
    RAISE EXCEPTION 'Inconsistent plan references';
  END IF;
  IF TG_OP='UPDATE' THEN
    IF (NEW.farm_id,NEW.analysis_run_id,NEW.item_id,NEW.created_by,NEW.revision,NEW.created_at)
      IS DISTINCT FROM (OLD.farm_id,OLD.analysis_run_id,OLD.item_id,OLD.created_by,OLD.revision,OLD.created_at) THEN
      RAISE EXCEPTION 'Plan identity is immutable';
    END IF;
    IF OLD.status<>'PENDING_APPROVAL' OR NEW.status<>'PENDING_APPROVAL' THEN
      IF (NEW.offer_id,NEW.recommended_packs,NEW.requested_packs,NEW.pack_size_snapshot,NEW.price_snapshot,NEW.lead_days_snapshot,NEW.total_idr,NEW.snapshot,NEW.edit_reason)
         IS DISTINCT FROM (OLD.offer_id,OLD.recommended_packs,OLD.requested_packs,OLD.pack_size_snapshot,OLD.price_snapshot,OLD.lead_days_snapshot,OLD.total_idr,OLD.snapshot,OLD.edit_reason) THEN
        RAISE EXCEPTION 'Cannot edit plan after leaving pending status';
      END IF;
      IF NEW.status<>OLD.status AND NEW.status<>'STALE' AND pg_trigger_depth()<=1 THEN
        RAISE EXCEPTION 'Insert a plan decision to change plan status';
      END IF;
      IF NEW.status='STALE' AND OLD.status<>'PENDING_APPROVAL' THEN RAISE EXCEPTION 'Only pending plans may become stale'; END IF;
      IF NEW.status=OLD.status THEN RAISE EXCEPTION 'Final/stale plan is immutable'; END IF;
      RETURN NEW;
    END IF;
  ELSIF NEW.status<>'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'New plan must start pending approval';
  END IF;
  IF a.status<>'READY' OR a.revision<>f.revision OR NEW.revision<>f.revision
    OR a.as_of_date<>(now() AT TIME ZONE f.timezone)::date THEN RAISE EXCEPTION 'Stale or invalid analysis'; END IF;
  IF a.selected_offer_id IS DISTINCT FROM NEW.offer_id OR NOT o.is_active OR NOT EXISTS(SELECT 1 FROM suppliers WHERE id=o.supplier_id AND active)
    OR NEW.pack_size_snapshot<>o.pack_size OR NEW.price_snapshot<>o.price_per_pack_idr OR NEW.lead_days_snapshot<>o.lead_time_days THEN
    RAISE EXCEPTION 'Offer snapshot invalid; analyze again for different supplier';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_plans_guard BEFORE INSERT OR UPDATE ON purchase_plans FOR EACH ROW EXECUTE FUNCTION fs_plan_guard();
CREATE TRIGGER purchase_plans_no_delete BEFORE DELETE ON purchase_plans FOR EACH ROW EXECUTE FUNCTION fs_immutable();

CREATE FUNCTION fs_apply_decision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p purchase_plans%ROWTYPE; f farms%ROWTYPE; a analysis_runs%ROWTYPE; newstatus "PlanStatus";
BEGIN
  SELECT farm_id INTO f.id FROM purchase_plans WHERE id=NEW.purchase_plan_id;
  SELECT * INTO f FROM farms WHERE id=f.id FOR UPDATE;
  SELECT * INTO p FROM purchase_plans WHERE id=NEW.purchase_plan_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.decided_by AND farm_id=p.farm_id AND role='OWNER' AND is_active) THEN
    RAISE EXCEPTION 'Only active owner can decide';
  END IF;
  SELECT * INTO a FROM analysis_runs WHERE id=p.analysis_run_id;
  CASE NEW.decision
    WHEN 'APPROVE' THEN
      IF p.status<>'PENDING_APPROVAL' OR p.revision<>f.revision OR a.as_of_date<>(now() AT TIME ZONE f.timezone)::date
      THEN RAISE EXCEPTION 'Cannot approve stale/non-pending plan'; END IF;
      newstatus='APPROVED';
    WHEN 'REJECT' THEN
      IF p.status<>'PENDING_APPROVAL' THEN RAISE EXCEPTION 'Only pending plan can be rejected'; END IF;
      newstatus='REJECTED';
    WHEN 'CANCEL' THEN
      IF p.status NOT IN ('PENDING_APPROVAL','APPROVED','STALE') THEN RAISE EXCEPTION 'Plan cannot be cancelled'; END IF;
      newstatus='CANCELLED';
    WHEN 'CLOSE' THEN
      IF p.status<>'APPROVED' THEN RAISE EXCEPTION 'Only approved plan can be closed'; END IF;
      newstatus='CLOSED';
  END CASE;
  UPDATE purchase_plans SET status=newstatus,updated_at=now() WHERE id=p.id;
  INSERT INTO audit_logs(farm_id,actor_id,action,entity_type,entity_id,metadata)
    VALUES(p.farm_id,NEW.decided_by,NEW.decision::text||'_PLAN','purchase_plan',p.id,jsonb_build_object('decisionId',NEW.id));
  RETURN NEW;
END $$;
CREATE TRIGGER plan_decisions_apply AFTER INSERT ON plan_decisions FOR EACH ROW EXECUTE FUNCTION fs_apply_decision();

-- Reporting/read helpers. Dates use the farm timezone, not server local time.
CREATE VIEW v_item_stock AS
SELECT i.id AS item_id,i.farm_id,i.sku,i.name,i.base_unit,i.min_stock,
 coalesce(sum(b.balance_qty),0)::numeric(14,3) AS physical_qty,
 coalesce(sum(b.balance_qty) FILTER(WHERE b.state='AVAILABLE' AND (b.expiry_date IS NULL OR b.expiry_date>(now() AT TIME ZONE f.timezone)::date)),0)::numeric(14,3) AS eligible_qty,
 coalesce(sum(b.balance_qty) FILTER(WHERE b.expiry_date<=(now() AT TIME ZONE f.timezone)::date),0)::numeric(14,3) AS expired_qty,
 coalesce(sum(b.balance_qty) FILTER(WHERE b.state='AVAILABLE' AND b.expiry_date>(now() AT TIME ZONE f.timezone)::date AND b.expiry_date<=(now() AT TIME ZONE f.timezone)::date+f.near_expiry_days),0)::numeric(14,3) AS near_expiry_qty,
 coalesce(sum(b.balance_qty) FILTER(WHERE b.state='HELD'),0)::numeric(14,3) AS held_qty
FROM items i JOIN farms f ON f.id=i.farm_id LEFT JOIN batches b ON b.item_id=i.id
GROUP BY i.id,f.id;

CREATE VIEW v_batch_reconciliation AS
SELECT b.id AS batch_id,b.item_id,b.batch_code,b.balance_qty,
 coalesce(sum(CASE WHEN m.type IN ('IN','ADJUST_IN') THEN m.qty ELSE -m.qty END),0)::numeric(14,3) AS ledger_qty,
 b.balance_qty=coalesce(sum(CASE WHEN m.type IN ('IN','ADJUST_IN') THEN m.qty ELSE -m.qty END),0) AS reconciled
FROM batches b LEFT JOIN stock_movements m ON m.batch_id=b.id GROUP BY b.id;
