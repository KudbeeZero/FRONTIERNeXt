-- Durable plot mint operations, persistent operator alerts, and row leases.
--
-- plot_mint_operations records each plot ASA create. The transaction id and validity
-- window are written BEFORE sending, so any process can settle an unknown outcome by
-- transaction id. The partial unique index allows one live operation per plot.
CREATE TABLE IF NOT EXISTS "plot_mint_operations" (
  "id" text PRIMARY KEY NOT NULL,
  "plot_id" integer NOT NULL,
  "phase" varchar(16) NOT NULL,
  "create_tx_id" text,
  "first_valid" bigint,
  "last_valid" bigint,
  "asset_id" bigint,
  "holder" text,
  "last_error" text,
  "created_at" bigint NOT NULL,
  "updated_at" bigint NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "plot_mint_operations_live_uidx"
  ON "plot_mint_operations" ("plot_id")
  WHERE "phase" in ('reserved', 'submitted', 'confirmed');

CREATE INDEX IF NOT EXISTS "plot_mint_operations_phase_idx" ON "plot_mint_operations" ("phase");

-- Persistent operator alerts: one open alert per (kind, subject).
CREATE TABLE IF NOT EXISTS "ops_alerts" (
  "id" text PRIMARY KEY NOT NULL,
  "kind" varchar(40) NOT NULL,
  "subject" text NOT NULL,
  "message" text NOT NULL,
  "occurrences" integer DEFAULT 1 NOT NULL,
  "created_at" bigint NOT NULL,
  "updated_at" bigint NOT NULL,
  "acknowledged_at" bigint
);

CREATE UNIQUE INDEX IF NOT EXISTS "ops_alerts_open_uidx"
  ON "ops_alerts" ("kind", "subject")
  WHERE "acknowledged_at" is null;

-- The retry queue: the original incident time (never reset) and a database-backed row lease.
ALTER TABLE "plot_mint_retry_queue"
  ADD COLUMN IF NOT EXISTS "incident_at" bigint DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS "lease_until" bigint DEFAULT 0 NOT NULL;

UPDATE "plot_mint_retry_queue" SET "incident_at" = "created_at" WHERE "incident_at" = 0;
