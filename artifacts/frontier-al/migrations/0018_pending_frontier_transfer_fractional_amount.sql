-- Preserve fractional ASCEND units in the transfer queue.
-- The pre-migration code stored ASCEND token units directly, not micro-units.
ALTER TABLE "pending_frontier_transfers"
  ALTER COLUMN "amount" TYPE numeric(20, 6)
  USING "amount"::numeric(20, 6);

-- Persist the signed transaction window before submission so a later drain can
-- distinguish a confirmed transfer from a transaction that safely expired.
ALTER TABLE "pending_frontier_transfers"
  ADD COLUMN IF NOT EXISTS "first_valid_round" bigint,
  ADD COLUMN IF NOT EXISTS "last_valid_round" bigint;
