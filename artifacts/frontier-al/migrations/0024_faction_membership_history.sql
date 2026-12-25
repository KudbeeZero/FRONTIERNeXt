-- Faction membership history (owner decision 2026-12-25). Additive only: one new table, one index, one trigger.
-- `players` keeps only the current faction; this table records every change so "which faction was this player in
-- when X happened?" has an exact answer (shared/factionMembership.ts). Rows are append-only: the trigger refuses
-- UPDATE, so history cannot be rewritten (rows go only when their player is deleted, by the cascade).
CREATE TABLE IF NOT EXISTS faction_membership_history (
  id               BIGSERIAL   PRIMARY KEY,
  player_id        VARCHAR(36) NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  faction          VARCHAR(20),
  previous_faction VARCHAR(20),
  kind             VARCHAR(10) NOT NULL CHECK (kind IN ('baseline','join','switch','leave')),
  ts               BIGINT      NOT NULL
);

CREATE INDEX IF NOT EXISTS faction_membership_history_player_idx ON faction_membership_history (player_id, ts DESC, id DESC);

CREATE OR REPLACE FUNCTION faction_membership_history_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'faction_membership_history is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS faction_membership_history_no_update ON faction_membership_history;
CREATE TRIGGER faction_membership_history_no_update BEFORE UPDATE ON faction_membership_history
  FOR EACH ROW EXECUTE FUNCTION faction_membership_history_append_only();

-- Baseline: a current member's faction is known exactly from their faction_joined_at onward (joining sets it; any
-- change resets it). Earlier history was never stored and stays unknown. Idempotent: only players with no rows yet.
INSERT INTO faction_membership_history (player_id, faction, previous_faction, kind, ts)
SELECT p.id, p.player_faction_id, NULL, 'baseline', p.faction_joined_at
FROM players p
WHERE p.player_faction_id IS NOT NULL
  AND p.faction_joined_at IS NOT NULL
  AND NOT p.is_ai
  AND NOT EXISTS (SELECT 1 FROM faction_membership_history h WHERE h.player_id = p.id);
