-- Base-mining rewards (rare minerals and loot boxes). Additive and idempotent:
-- no existing rows or columns change, so it is safe to run in any order relative
-- to the other recent migrations (0019, 0020).
ALTER TABLE "territory_bases" ADD COLUMN IF NOT EXISTS "reward_progress" double precision DEFAULT 0 NOT NULL;

CREATE TABLE IF NOT EXISTS "territory_rewards" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "player_id" varchar(36) NOT NULL,
  "parcel_id" varchar(36) NOT NULL,
  "collected_at" bigint NOT NULL,
  "rolls" integer NOT NULL,
  "minerals" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "loot_boxes" integer DEFAULT 0 NOT NULL,
  "loot_box_tier" varchar(10) DEFAULT 'common' NOT NULL,
  "moved" jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS "territory_rewards_player_idx" ON "territory_rewards" ("player_id", "collected_at");
