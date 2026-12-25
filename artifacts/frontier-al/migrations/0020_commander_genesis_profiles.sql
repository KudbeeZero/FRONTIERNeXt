-- Personal Commanders and private Genesis (DNA) profiles. Additive only: no existing table or row changes.
--
-- personal_commanders: ONE free, account-bound Commander per player (UNIQUE player_id). Not an NFT, never transferred.
-- commander_genesis_profiles: private, versioned DNA. subject_kind says whose DNA it is:
--   'personal' - the player's personal Commander (commander_id = personal_commanders.id), account-bound;
--   'officer'  - a purchased Commander NFT (commander_id = the existing CommanderAvatar id). Officer DNA follows the asset:
--                its player_id is only who performed the ceremony; reads authorise against CURRENT ownership.
-- Seeds stay in this server-only table; no Player/Commander JSON is changed.
CREATE TABLE IF NOT EXISTS personal_commanders (
  id          VARCHAR(36) PRIMARY KEY,
  player_id   VARCHAR(36) NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
  name        VARCHAR(24) NOT NULL CHECK (char_length(name) BETWEEN 2 AND 24),
  created_at  BIGINT NOT NULL,
  renamed_at  BIGINT,
  -- Deployment lock, the same rule as an Officer's lockedUntil (COMMANDER_LOCK_MS per deployment).
  locked_until BIGINT
);
-- Databases that already created the table in a preview build get the column too.
ALTER TABLE personal_commanders ADD COLUMN IF NOT EXISTS locked_until BIGINT;

CREATE TABLE IF NOT EXISTS commander_genesis_profiles (
  commander_id       VARCHAR(36) PRIMARY KEY,
  player_id          VARCHAR(36) NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  subject_kind       VARCHAR(8)  NOT NULL DEFAULT 'officer' CHECK (subject_kind IN ('personal', 'officer')),
  archetype          VARCHAR(16) NOT NULL CHECK (archetype IN ('sentinel', 'phantom', 'reaper', 'architect', 'diplomat')),
  generator_version  INTEGER NOT NULL,
  dna                JSONB NOT NULL CHECK (jsonb_typeof(dna) = 'array' AND jsonb_array_length(dna) = 10),
  dna_hash           VARCHAR(64) NOT NULL CHECK (dna_hash ~ '^[0-9a-f]{64}$'),
  private_seed       TEXT NOT NULL CHECK (char_length(private_seed) = 44 AND private_seed ~ '^[A-Za-z0-9+/]{43}=$'),
  created_at         BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS commander_genesis_profiles_player_idx
  ON commander_genesis_profiles(player_id);
