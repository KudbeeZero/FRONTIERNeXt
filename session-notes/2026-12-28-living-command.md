# 2026-12-28: living command, battle and sound

Branch `feat/living-command` (local only, on top of `d438e4a`, the immersive destinations build).

## What changed for a player
- **War Table** is a place of its own next to the War Room: choose an objective, choose who leads and what to send, see the server's odds, review, launch. The old dialog is gone from the desktop.
- **Battlefront** lists your battles, your defences and how past ones ended, and opens the battle on the same screen. The aftermath shows only what the server recorded.
- **Officers**: roster with state, rest time and what each really adds. No ranks or abilities were invented.
- **Activity feed**: what happened to you, from the game's own events, each with a way to the place it is about.
- **Campaign**: a fifth chapter, Influence. No reward and no rule was added.
- **Planet**: an amber marker when your own stores are full, and a "Calm map" switch that hides life, markers and other players' battles.
- **Armory pictures**: 42 new weapon pictures, drawn from 3D models made for this game.
- **Sound**: 21 pieces of original music on one theme, 9 surroundings, 20 effects, a sound menu with volumes and four presets, an opening that follows its music, and a listening page at `/soundtrack`. See `artifacts/frontier-al/docs/SOUNDTRACK.md`.
- **Marketplace**: trade requests now carry the player's session. On `d438e4a` every trade in a browser was refused.

## What did not change
No cost, reward, timer, odds, payment rule or server route.

## Known limits
- The music is computed, not recorded, and shorter than the lengths the owner asked for. Nobody has judged it by ear yet.
- The dependency audit warns as before; the repair plan is `FRONTIER_EVIDENCE/dependency-audit/WORK-PACKAGE.md`.
- An offer larger than one's stores can be posted; the server refuses it when somebody accepts. That is an existing server rule and was left alone.
- Wallet-signed payments are not covered here.
