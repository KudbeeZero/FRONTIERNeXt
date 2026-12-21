# 2026-12-21 — Shared Commander answer service

**What:** one deterministic service answers six questions for the signed-in player: how the civilization is doing, which territory needs attention, what can be upgraded, where to expand, whether they are under attack, and the most vulnerable territory. Each answer cites the plots it used and gives a focus target for the globe. Served at `GET /api/intelligence/commander-answer` (by `question` id or free `text`) and through the Frontier MCP tool `commander_answer`.

**Single source:** the Tactical Terminal, the MCP tool and the globe will read this service, so they report the same facts. Free text maps to a question by fixed keyword rules; unknown text is refused with the list of supported questions.

**Rules, documented:**
- Upgrade prices come from `UPGRADE_COSTS` in `shared/schema.ts`, not a copy.
- Expansion targets the nearest unclaimed land to an owned plot, excluding water and contested plots.
- A contested territory always gets an answer, even when no matching attack record exists (fixed after review).
- Production is not estimated; the state does not carry per-parcel yield.

**Privacy:** built on the briefing service, so it reads only the viewer's scoped state and the verified session.

**Verification:** intelligence specs 28/28 (including answer rules, privacy, determinism and the contested-without-record case); server suite 965 passed, 0 failed.
