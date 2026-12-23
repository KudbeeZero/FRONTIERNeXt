# 2026-12-19 — Phase 2: performance and planetary immersion

Branch `feat/living-territory`, draft PR #298. Not merged or deployed.

- **Sync:** the world is sent once, then only changes (`shared/stateSync.ts`,
  `server/stateFeed.ts`). Responses are compressed.
- **Globe:** camera flies down to a territory and tilts; new building models,
  faction pads and lights, construction scaffold, selection ring, clouds,
  atmosphere, planet view. The unplaced-tile white square is gone.
- **Commander:** recorded history, "why" explanations, a player-chosen focus and
  faction voices. Rule-based; no external AI.
- **Layout:** collapsible side panels (closed on tablets), network name on the
  landing page, mobile "Develop" button opens plot management.
- **Docs:** `docs/UPSTASH_AI_CIVILIZATIONS.md` (plan only, nothing provisioned).
  The subplot and terraforming audit is kept local until the owner has read it.

Outstanding before release: migration 0017, independent security review and the
owner's security items.
