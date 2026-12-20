CREATE TABLE IF NOT EXISTS "territory_bases" (
  "parcel_id" varchar(36) PRIMARY KEY NOT NULL,
  "owner_id" varchar(36) NOT NULL,
  "buildings" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "construction" jsonb,
  "stock" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "accrued_at" bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS "territory_players" (
  "player_id" varchar(36) PRIMARY KEY NOT NULL,
  "food" integer DEFAULT 0 NOT NULL,
  "research" integer DEFAULT 0 NOT NULL,
  "starter_claimed_at" bigint,
  "collections" integer DEFAULT 0 NOT NULL,
  "last_seen_at" bigint
);

CREATE TABLE IF NOT EXISTS "commander_messages" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "player_id" varchar(36) NOT NULL,
  "ts" bigint NOT NULL,
  "role" varchar(12) NOT NULL,
  "lines" jsonb NOT NULL,
  "actions" jsonb DEFAULT '[]'::jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS "commander_messages_player_ts_idx" ON "commander_messages" ("player_id", "ts");
