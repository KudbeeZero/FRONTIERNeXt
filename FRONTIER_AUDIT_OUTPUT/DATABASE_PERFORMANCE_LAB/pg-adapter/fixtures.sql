-- fixtures.sql — FRONTIER pg-adapter (portable PostgreSQL)
-- Seeds synthetic datasets for measurement in a DISPOSABLE environment.
-- Does NOT connect to persistent Neon. Run against a local/rehearsal Postgres.
-- Generates: 21000 parcels, 189000 subplot positions, buildings, ownership, production.

BEGIN;

CREATE TABLE IF NOT EXISTS parcels (
  id bigint PRIMARY KEY,
  plot_id bigint NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  biome text NOT NULL,
  owner_id text,
  active_battle_id text
);

CREATE TABLE IF NOT EXISTS sub_parcels (
  id text PRIMARY KEY,
  parent_plot_id bigint NOT NULL,
  sub_index integer NOT NULL,
  owner_id text,
  owner_type text,
  improvements jsonb NOT NULL DEFAULT '[]',
  resource_yield_fraction real NOT NULL DEFAULT 1.0/9.0,
  archetype text,
  archetype_level integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS buildings (
  id text PRIMARY KEY,
  sub_parcel_id text NOT NULL,
  type text NOT NULL,
  level integer NOT NULL,
  completed_at bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS production (
  id bigint PRIMARY KEY,
  rate_per_tick integer NOT NULL DEFAULT 10,
  last_collected bigint NOT NULL DEFAULT 0,
  storage bigint NOT NULL DEFAULT 100
);

CREATE INDEX IF NOT EXISTS sub_parcels_parent_plot_idx ON sub_parcels(parent_plot_id);
CREATE INDEX IF NOT EXISTS sub_parcels_owner_idx ON sub_parcels(owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS sub_parcels_parent_sub_uq ON sub_parcels(parent_plot_id, sub_index);

-- Seed parcels (21000)
INSERT INTO parcels (id, plot_id, lat, lng, biome, owner_id, active_battle_id)
SELECT g, g, (g % 100)::float / 100.0, ((g / 100) % 100)::float / 100.0,
       (ARRAY['forest','plains','mountain','desert','water','tundra','volcanic','swamp'])[1 + (g % 8)],
       CASE WHEN g % 10 = 0 THEN 'u' || (g % 1000) ELSE NULL END,
       NULL
FROM generate_series(1, 21000) AS g;

-- Seed subplots (189000 = 21000 * 9)
INSERT INTO sub_parcels (id, parent_plot_id, sub_index, owner_id, owner_type, improvements, resource_yield_fraction, archetype, archetype_level)
SELECT 'sp' || p || '_' || s, p, s,
       CASE WHEN s = 0 THEN 'u' || (p % 1000)
            WHEN p % 7 = 0 THEN 'u' || (p % 1000)
            ELSE NULL END,
       CASE WHEN s = 0 THEN 'center' ELSE 'surround' END,
       CASE WHEN s = 0 THEN jsonb_build_array(jsonb_build_object('type','center','level',1)) ELSE '[]'::jsonb END,
       1.0/9.0,
       CASE WHEN s % 3 = 0 THEN 'resource' WHEN s % 3 = 1 THEN 'trade' WHEN s % 3 = 2 THEN 'fortress' ELSE NULL END,
       1
FROM generate_series(1, 21000) AS p
CROSS JOIN generate_series(0, 8) AS s;

-- Seed buildings (one per subplot for simplicity)
INSERT INTO buildings (id, sub_parcel_id, type, level, completed_at)
SELECT id, id, 'storage', 1, 0 FROM sub_parcels;

-- Seed production (per parcel)
INSERT INTO production (id, rate_per_tick, last_collected, storage)
SELECT g, 10, 0, 100 FROM generate_series(1, 21000) AS g;

COMMIT;

-- Verification: counts
SELECT (SELECT COUNT(*) FROM parcels) AS parcels,          -- expect 21000
       (SELECT COUNT(*) FROM sub_parcels) AS subplots,      -- expect 189000
       (SELECT COUNT(*) FROM buildings) AS buildings,       -- expect 189000
       (SELECT COUNT(*) FROM production) AS production;     -- expect 21000
