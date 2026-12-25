-- Commander memory: what a player's personal Commander remembers. Additive only: one new table and one index.
-- Rows are derived deterministically from verified game state (shared/commanderMemory.ts deriveMemories); the
-- UNIQUE (player_id, memory_key) constraint makes ingestion idempotent across retries, concurrency and restarts.
-- Account-scoped: never shared between players, never transferred with an Officer.
CREATE TABLE IF NOT EXISTS commander_memories (
  id           VARCHAR(36) PRIMARY KEY,
  player_id    VARCHAR(36) NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  kind         VARCHAR(24) NOT NULL CHECK (kind IN ('naming','preference','first_settlement','territory','construction','battle','officer','objective')),
  memory_key   VARCHAR(160) NOT NULL,
  occurred_at  BIGINT NOT NULL,
  title        VARCHAR(200) NOT NULL,
  body         TEXT NOT NULL,
  refs         JSONB NOT NULL DEFAULT '{}'::jsonb,
  importance   SMALLINT NOT NULL DEFAULT 1 CHECK (importance BETWEEN 1 AND 3),
  recorded_at  BIGINT NOT NULL,
  UNIQUE (player_id, memory_key)
);

CREATE INDEX IF NOT EXISTS commander_memories_player_idx ON commander_memories (player_id, occurred_at DESC);
