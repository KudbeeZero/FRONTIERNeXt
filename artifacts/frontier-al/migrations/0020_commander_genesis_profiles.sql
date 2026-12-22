-- Private, versioned DNA for an existing owned Commander.
-- Seeds stay in this server-only table; no Player/Commander JSON is changed.
CREATE TABLE IF NOT EXISTS commander_genesis_profiles (
  commander_id       VARCHAR(36) PRIMARY KEY,
  player_id          VARCHAR(36) NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  archetype          VARCHAR(16) NOT NULL CHECK (archetype IN ('sentinel', 'phantom', 'reaper', 'architect', 'diplomat')),
  generator_version  INTEGER NOT NULL,
  dna                JSONB NOT NULL CHECK (jsonb_typeof(dna) = 'array' AND jsonb_array_length(dna) = 10),
  dna_hash           VARCHAR(64) NOT NULL CHECK (dna_hash ~ '^[0-9a-f]{64}$'),
  private_seed       TEXT NOT NULL CHECK (char_length(private_seed) = 44 AND private_seed ~ '^[A-Za-z0-9+/]{43}=$'),
  created_at         BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS commander_genesis_profiles_player_idx
  ON commander_genesis_profiles(player_id);
