-- =====================================================================
-- Raw SQL constraints that Prisma schema syntax cannot express.
--
-- WHEN TO USE:
--   1. Run:  npx prisma migrate dev --name init --create-only
--   2. Open: prisma/migrations/<timestamp>_init/migration.sql
--   3. Paste this ENTIRE file at the END of that migration.sql
--   4. Then apply: npx prisma migrate dev
--
-- Table and column names below match the @map / @@map names in schema.prisma.
-- =====================================================================

-- ---------- users ----------
-- Case-insensitive email uniqueness (the service also lowercases emails).
CREATE UNIQUE INDEX "users_email_lower_key" ON "users" (lower("email"));

-- ---------- addresses ----------
-- At most one default address per user.
CREATE UNIQUE INDEX "addresses_one_default_per_user"
  ON "addresses" ("user_id") WHERE "is_default" = true;

-- ---------- products ----------
ALTER TABLE "products" ADD CONSTRAINT "products_price_non_negative"
  CHECK ("price" >= 0);

-- Discount is either fully absent or fully valid.
ALTER TABLE "products" ADD CONSTRAINT "products_discount_valid" CHECK (
  ("discount_type" IS NULL AND "discount_value" IS NULL)
  OR (
    "discount_type" IS NOT NULL
    AND "discount_value" IS NOT NULL
    AND "discount_value" > 0
    AND ("discount_type" <> 'PERCENTAGE' OR "discount_value" <= 100)
    AND ("discount_type" <> 'FIXED' OR "discount_value" <= "price")
  )
);

ALTER TABLE "products" ADD CONSTRAINT "products_discount_window_valid" CHECK (
  "discount_starts_at" IS NULL
  OR "discount_ends_at" IS NULL
  OR "discount_ends_at" > "discount_starts_at"
);

-- ---------- product_variants ----------
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_price_override_non_negative"
  CHECK ("price_override" IS NULL OR "price_override" >= 0);

ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_stock_non_negative"
  CHECK ("stock_quantity" >= 0);

-- ---------- product_images ----------
-- At most one primary image per product.
CREATE UNIQUE INDEX "product_images_one_primary_per_product"
  ON "product_images" ("product_id") WHERE "is_primary" = true;

-- ---------- shipping_rates ----------
ALTER TABLE "shipping_rates" ADD CONSTRAINT "shipping_rates_cost_non_negative"
  CHECK ("cost" >= 0);

-- ---------- orders ----------
ALTER TABLE "orders" ADD CONSTRAINT "orders_amounts_non_negative" CHECK (
  "subtotal" >= 0
  AND "discount_amount" >= 0
  AND "shipping_cost" >= 0
  AND "total" >= 0
);

ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_not_above_subtotal"
  CHECK ("discount_amount" <= "subtotal");

ALTER TABLE "orders" ADD CONSTRAINT "orders_total_matches_parts"
  CHECK ("total" = "subtotal" - "discount_amount" + "shipping_cost");

-- Stock can only have been restored on a cancelled or returned order.
ALTER TABLE "orders" ADD CONSTRAINT "orders_stock_restored_only_when_closed"
  CHECK ("stock_restored_at" IS NULL OR "status" IN ('CANCELLED', 'RETURNED'));

-- ---------- order_items ----------
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_positive"
  CHECK ("quantity" > 0);

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_prices_valid" CHECK (
  "unit_price" >= 0
  AND "discount_per_unit" >= 0
  AND "discount_per_unit" <= "unit_price"
);

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_line_total_matches"
  CHECK ("line_total" = ("unit_price" - "discount_per_unit") * "quantity");

-- ---------- order_status_history ----------
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_status_changed"
  CHECK ("from_status" IS DISTINCT FROM "to_status");

-- ---------- payments ----------
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_non_negative"
  CHECK ("amount" >= 0);

ALTER TABLE "payments" ADD CONSTRAINT "payments_paid_has_timestamp"
  CHECK ("status" <> 'PAID' OR "paid_at" IS NOT NULL);

  -- ---------- refresh_tokens ----------
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_expiry_after_creation"
  CHECK ("expires_at" > "created_at");