-- Category names must be unique ignoring letter case and surrounding/repeated whitespace.
CREATE UNIQUE INDEX "categories_name_normalized_key"
  ON "categories" (lower(regexp_replace(btrim("name"), '\s+', ' ', 'g')));

ALTER TABLE "categories" ADD CONSTRAINT "categories_name_not_blank"
  CHECK (btrim("name") <> '');

ALTER TABLE "categories" ADD CONSTRAINT "categories_sort_order_non_negative"
  CHECK ("sort_order" >= 0);