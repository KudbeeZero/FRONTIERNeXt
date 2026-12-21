# 2026-12-21 — Player-scoped Commander briefing (PR #309)

**What:** a deterministic, read-only briefing for the signed-in player: owned territory, affordable troops, the active Commander, territories needing attention, upgrade candidates, pending attacks against the player, and the player's own events in a chosen window. Served at `GET /api/intelligence/commander-briefing` and through the Frontier MCP tool `commander_briefing`.

**Privacy:** the viewer comes only from the verified session (`getAuth`). The input is viewer-scoped state, so other players' economies are redacted. Battle text is never returned: offline entries carry type, timestamp and plot id only, because battle reports include the defender's pillaged amounts.

**Honesty about history:** the state carries the 50 newest events across all players. `offline.complete` says whether the feed reaches back to the window start, and `offline.coveredFrom` gives the oldest event covered. An empty feed is reported as incomplete, the conservative reading.

**Determinism:** parcels are sorted by plot id; events and battles break timestamp ties by id.

**Not included:** production (per-parcel yield is not in the scoped state, so it is reported as pending, not estimated).

**Review history:** independent review of 4323657 found two important issues (battle text leaked pillage amounts; the event window could look complete when it was not). Both were fixed with failing-first tests. A re-review of 4a0fd11 found only nits, which were fixed here.

**Verification:** briefing and answer specs pass (28 tests); server suite 963 passed on 4a0fd11; live authenticated MCP call returns the corrected fields, and an unauthenticated call is refused.
