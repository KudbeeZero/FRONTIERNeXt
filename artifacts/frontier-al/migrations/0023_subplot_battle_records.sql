-- Subplot battle records: one durable row per resolved subplot strike, readable by both parties. Additive only:
-- one new table and two indexes. The battle id is the primary key, so recording is idempotent and a replayed
-- notification after a reconnect can never create a second record. Names are snapshotted at the time of the
-- fight; seen-at columns are per side, so one player acknowledging a record never hides it from the other.
CREATE TABLE IF NOT EXISTS subplot_battle_records (
  id                VARCHAR(36) PRIMARY KEY,
  sub_parcel_id     VARCHAR(36) NOT NULL,
  parent_plot_id    INTEGER     NOT NULL,
  parent_parcel_id  VARCHAR(36) NOT NULL,
  sub_index         INTEGER     NOT NULL CHECK (sub_index BETWEEN 0 AND 8),
  attacker_id       VARCHAR(36) NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  defender_id       VARCHAR(36) NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  attacker_name     VARCHAR(80) NOT NULL,
  defender_name     VARCHAR(80) NOT NULL,
  outcome           VARCHAR(20) NOT NULL CHECK (outcome IN ('attacker_wins','defender_wins')),
  attacker_power    REAL        NOT NULL,
  defender_power    REAL        NOT NULL,
  ownership_changed BOOLEAN     NOT NULL,
  ts                BIGINT      NOT NULL,
  attacker_seen_at  BIGINT,
  defender_seen_at  BIGINT
);

CREATE INDEX IF NOT EXISTS subplot_battle_records_attacker_idx ON subplot_battle_records (attacker_id, ts DESC);
CREATE INDEX IF NOT EXISTS subplot_battle_records_defender_idx ON subplot_battle_records (defender_id, ts DESC);
