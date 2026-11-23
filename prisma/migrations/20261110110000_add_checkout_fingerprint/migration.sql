-- Checkout idempotency must distinguish a genuine retry from reuse of a key with different data.
-- Existing historical orders predate fingerprints and retain the empty sentinel value.
ALTER TABLE "orders" ADD COLUMN "checkout_fingerprint" TEXT NOT NULL DEFAULT '';
ALTER TABLE "orders" ALTER COLUMN "checkout_fingerprint" DROP DEFAULT;
