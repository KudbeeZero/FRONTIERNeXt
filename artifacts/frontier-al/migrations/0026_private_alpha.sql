-- Private alpha (ALPHA_MODE, off by default): invitations and tester accounts. Additive only. Codes and keys are stored as hashes.
CREATE TABLE IF NOT EXISTS alpha_invites (
  id         VARCHAR(36) PRIMARY KEY,
  code_hash  VARCHAR(64) NOT NULL UNIQUE,
  label      VARCHAR(80) NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  revoked_at BIGINT,
  used_at    BIGINT
);
CREATE TABLE IF NOT EXISTS alpha_accounts (
  id            VARCHAR(36) PRIMARY KEY,
  invite_id     VARCHAR(36) NOT NULL UNIQUE REFERENCES alpha_invites(id),
  address       VARCHAR(64) NOT NULL UNIQUE,
  player_id     VARCHAR(36) UNIQUE REFERENCES players(id) ON DELETE SET NULL,
  name          VARCHAR(40) NOT NULL,
  key_hash      VARCHAR(64) NOT NULL UNIQUE,
  created_at    BIGINT NOT NULL,
  last_seen_at  BIGINT NOT NULL,
  disabled_at   BIGINT,
  sessions_from BIGINT NOT NULL DEFAULT 0
);
