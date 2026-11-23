-- Variant options are unique per product ignoring letter case and surrounding/repeated whitespace.
CREATE UNIQUE INDEX "product_variants_options_normalized_key"
  ON "product_variants" (
    "product_id",
    lower(regexp_replace(btrim("color"), '\s+', ' ', 'g')),
    lower(regexp_replace(btrim("size"), '\s+', ' ', 'g'))
  );

ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_color_not_blank"
  CHECK (btrim("color") <> '');

ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_size_not_blank"
  CHECK (btrim("size") <> '');

-- A soft-deleted variant can never be purchasable.
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_deleted_not_active"
  CHECK ("deleted_at" IS NULL OR "is_active" = false);