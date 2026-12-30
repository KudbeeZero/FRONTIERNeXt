# 2026-12-29: living world

Branch `security/battle-disclosure`, from `cb3cda3`. Local only: not pushed, not deployed, not checked by Kilo. No migration.

**What was built**
- Replay privacy: outsiders learn how a battle ended, not what was sent, spent or taken. This closes the gap reported overnight.
- The five defects Kilo found on the live alpha.
- Settlements as places on the game's own globe (`client/src/lib/living`, `LivingBases.tsx`), switch `VITE_LIVING_ARCHITECTURE_ENABLED`:
  descent, tour, on foot, officers' posts, subplots, construction by the server's clock. Drawing only; no rule or figure changes.
- Replay inside the Battlefront, switches `VITE_BATTLE_REPLAY_ENABLED` and `BATTLE_REPLAY_ENABLED`.
- Daily sealed backups with a restore rehearsal, and `GET /health/status` (`HEALTH_CHECKS`). See [BACKUPS.md](../docs/BACKUPS.md). No provider was contacted.

- After Kilo's Phase 7 report: a refused ASCEND claim no longer says "added to your balance" or plays the confirming sound (P7-ECON-05).

**Correction (P7-REPLAY-04, found by Kilo).** "An altered replay is refused" holds only for sealed copies in object storage. With storage off, as in
the alpha, a replay is rebuilt from the database, and someone who can write to the database can change it unnoticed. Noticing that needs a
fingerprint kept from the moment of settlement. Not built; a separate decision.

**Things worth knowing**
- three.js builds a separate program for each combination of lights and shadows. The canvas therefore keeps one shadow setting from its first
  frame, and the planet's close-up surface is prepared again when the settlement's sun appears. Otherwise landing stops the picture for 6 seconds.
- Buildings are painted first, then the land, then the sky. All of them are "transparent" only to be sorted after the plot tiles.
- On Intel HD 530 the number of pixels is the limit during a visit, so the resolution steps down there on slow computers.

**Open:** a real phone, a quiet computer for speed, a bucket and a read-only login for the backups, and Kilo's check.
