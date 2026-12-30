-- Officer careers (experimental, OFFICER_EVOLUTION off by default). Additive only: three new tables, one nullable column and
-- two triggers. No existing row changes; with the feature off nothing reads or writes any of it.
CREATE TABLE IF NOT EXISTS officer_records (
  officer_id    VARCHAR(36) PRIMARY KEY,
  player_id     VARCHAR(36) NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  rank          INTEGER NOT NULL DEFAULT 0,
  allocation    JSONB   NOT NULL DEFAULT '{}',
  service       JSONB   NOT NULL DEFAULT '{}',
  duty          VARCHAR(20),
  duty_since    BIGINT,
  duty_ended_at BIGINT,
  courses       JSONB   NOT NULL DEFAULT '{}',
  training      JSONB,
  quals         JSONB   NOT NULL DEFAULT '{}',
  weapon_id     VARCHAR(36) UNIQUE,
  version       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS officer_records_player_idx ON officer_records (player_id);

CREATE TABLE IF NOT EXISTS officer_posts (
  key           VARCHAR(80) PRIMARY KEY,
  officer_id    VARCHAR(36) NOT NULL REFERENCES officer_records(officer_id) ON DELETE CASCADE,
  player_id     VARCHAR(36) NOT NULL,
  duty          VARCHAR(20) NOT NULL,
  parcel_id     VARCHAR(36) NOT NULL,
  sub_parcel_id VARCHAR(36),
  since         BIGINT NOT NULL,
  effect        JSONB  NOT NULL
);
CREATE INDEX IF NOT EXISTS officer_posts_officer_idx ON officer_posts (officer_id);
CREATE INDEX IF NOT EXISTS officer_posts_player_idx  ON officer_posts (player_id);
CREATE INDEX IF NOT EXISTS officer_posts_parcel_idx  ON officer_posts (parcel_id);

CREATE TABLE IF NOT EXISTS officer_log (
  id         BIGSERIAL PRIMARY KEY,
  officer_id VARCHAR(36) NOT NULL,
  -- No foreign key on purpose: the trigger below writes here while it holds the land, and the key check would wait for the
  -- player's row, which that player's own change may hold while it waits for the land (a deadlock).
  player_id  VARCHAR(36) NOT NULL,
  ts         BIGINT NOT NULL,
  kind       VARCHAR(20) NOT NULL,
  text       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS officer_log_officer_idx ON officer_log (officer_id, id);

ALTER TABLE territory_bases ADD COLUMN IF NOT EXISTS crew JSONB;

-- Land can change hands by purchase, resale, a won strike or a future rule. The database itself ends the old owner's posts in
-- the same transaction, so no path can forget it and no officer can ever pass to a buyer. WHEN keeps every other update free.
CREATE OR REPLACE FUNCTION officer_posts_end_with_ownership() RETURNS trigger AS $$
DECLARE t BIGINT := (extract(epoch FROM clock_timestamp()) * 1000)::bigint;
BEGIN
  IF TG_TABLE_NAME = 'parcels' THEN
    UPDATE territory_bases SET crew = NULL WHERE parcel_id = OLD.id AND crew IS NOT NULL;
  END IF;
  WITH gone AS (
    DELETE FROM officer_posts p
    WHERE (TG_TABLE_NAME = 'parcels' AND p.parcel_id = OLD.id AND p.sub_parcel_id IS NULL)
       OR (TG_TABLE_NAME = 'sub_parcels' AND p.sub_parcel_id = OLD.id)
    RETURNING p.key, p.officer_id, p.player_id
  ), ended AS (
    UPDATE officer_records r SET duty_ended_at = t, version = r.version + 1
    WHERE r.officer_id IN (SELECT officer_id FROM gone)
      AND NOT EXISTS (SELECT 1 FROM officer_posts q WHERE q.officer_id = r.officer_id AND q.key NOT IN (SELECT key FROM gone))
  )
  INSERT INTO officer_log (officer_id, player_id, ts, kind, text)
  SELECT officer_id, player_id, t, 'relieved', 'Relieved: the land changed hands' FROM gone;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS officer_posts_parcel_owner ON parcels;
CREATE TRIGGER officer_posts_parcel_owner AFTER UPDATE OF owner_id ON parcels
  FOR EACH ROW WHEN (OLD.owner_id IS DISTINCT FROM NEW.owner_id) EXECUTE FUNCTION officer_posts_end_with_ownership();
DROP TRIGGER IF EXISTS officer_posts_subplot_owner ON sub_parcels;
CREATE TRIGGER officer_posts_subplot_owner AFTER UPDATE OF owner_id ON sub_parcels
  FOR EACH ROW WHEN (OLD.owner_id IS DISTINCT FROM NEW.owner_id) EXECUTE FUNCTION officer_posts_end_with_ownership();
