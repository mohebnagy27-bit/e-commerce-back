-- Supports dashboard paid-revenue filtering by payment status and date without altering data.
CREATE INDEX "payments_status_paid_at_idx" ON "payments"("status", "paid_at");
