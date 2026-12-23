# 2026-12-21 — Six Commander answers in the Tactical Terminal

**What:** the terminal's existing ask route (`POST /api/actions/commander/ask`) now answers the six intelligence questions from the shared answer service. Other messages still go to the existing rules engine. The answer is stored as a normal Commander message, so history persists.

**Contract:** the answer maps onto the terminal's existing action contract in `shared/commander.ts`:
- Show on Globe → the existing `focus` action (the HUD's `showOnMap`).
- Inspect Territory → the existing `open_base` action.
- View Defenses → new `view_defenses` action, opens the territory base panel.
- Review Resources → new `review_resources` action, opens the base panel without a parcel.

**Known limitation:** Review Resources has no parcel, so the base panel shows the first territory the player holds. The Commander's reply states the stores directly. A per-territory resource view is a follow-up.

**Authentication:** the ask route already verifies player ownership (`assertPlayerOwnership` in the territory route helper) before answering. No new authentication was needed.

**Verification:**
- Reply mapper spec: 2/2.
- Intelligence, commander and territory specs: 94/94.
- Full server suite: 993 passed, 0 failed.
- Live (local LocalNet game, dev session): four terminal questions answered from game state with the expected actions.

**Not in this change:** the globe focus improvements (reduced motion, tactical indicator, return to viewpoint) and the browser walkthrough. These are a separate unit.
