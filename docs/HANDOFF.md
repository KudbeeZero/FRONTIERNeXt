# HANDOFF — the baton (concise)

> Single source of truth for "what's next." Full prior history:
> [docs/HANDOFF_LOG.md](./HANDOFF_LOG.md) (frozen at the baton split) and the git history of this file.
> Protocol: [docs/SESSION_PROTOCOL.md](./SESSION_PROTOCOL.md). One agent runs the loop end-to-end via **/ship**.

## Current (2026-12-29): private alpha live, everything else local

Owner: build and test locally; the private alpha on Fly.io is the one exception, and each deployment needs approval. No other deployment, no public website rebuild, no hosted database, no paid services, no real blockchain transactions, and no merge that deploys. Public release is a separate decision.

Roles: Claude 1 leads and integrates (only Claude 1 merges, with owner approval). Codex implements. Kilo is independent QA. Claude 2 is not used this cycle.

## Done
- **Private alpha is live** (owner approved, 2026-12-29) at version `061ac7b`. It stays frozen while Kilo checks it.
- **Overnight line** (local only, not deployed), last branch `research/battle-v2`: settlement and replay together, sealed backups, object storage
  (off), Redis time limit, replay page, Living Architecture page, battle engine V2 experiment. See `session-notes/2026-12-29-overnight.md`.
- **Living world** (local only, not deployed), branch `security/battle-disclosure` on `cb3cda3`: settlements as places on the real globe, officers' posts,
  subplots, replay inside the game, all switched off by default; replay privacy and the first testers' defects fixed; daily sealed backups and a health
  answer prepared, not switched on. See `session-notes/2026-12-29-living-world.md`.
  `verify:full` on `cbbcc7e`: PASS-PENDING-MANUAL (server 1,732 passed and 315 skipped, client 1,606, database 316; browser acceptance is Kilo's).
- **Local main candidate** `integration/frontier-main-v1` (local only): every finished unit in one line, from the economic integrity work to the
  officer careers (switched off), plus security updates of packages. Start with [MAIN_INTEGRATION.md](./MAIN_INTEGRATION.md), then
  [RELEASE_NOTES_LOCAL.md](./RELEASE_NOTES_LOCAL.md), [FEATURE_FLAGS.md](./FEATURE_FLAGS.md) and [DATABASE_MIGRATIONS.md](./DATABASE_MIGRATIONS.md).
- Records of the parts: [performance](./PR_WORLD_REFRESH.md), [second part](./PR_VELOCITY_2.md), [officer careers](./PR_OFFICER_EVOLUTION.md), and the dated session notes.
- The `verify:full` stamp of each final commit is the record of verification.

## NEXT
0. Kilo's Phase 7 report on `cb3cda3` is in (`FRONTIER_EVIDENCE/phase7-world-quality/kilo/`). P7-ECON-05 is fixed in `cbbcc7e`; P7-REPLAY-04 (a replay
   changed inside the database is not noticed) is open and needs a design. Next: Kilo checks the living-world line.
   Earlier order: Kilo's result on the live alpha, then on the overnight and living-world lines. After a GO and the owner's word: deploy the corrections. Not before.
   Then, with approval: daily sealed backups outside Fly, an outside uptime alert, the new headquarters on the globe behind a switch.
1. Kilo checks the candidate (`FRONTIER_EVIDENCE/main-v1/KILO_HANDOFF.md`). Fix what is confirmed.
2. Only then: move local `main` forward and set the local tag `frontier-local-integrated-v1`. Never push either.
3. Owner plays the integrated game on 5300 and decides about 5090 (`FRONTIER_EVIDENCE/velocity2/OWNER_UPDATE_PLAN.md`). Never reset it.
4. Next unit, recommended: the owner's land rules for the computer players (`feat/ai04-acquisition-limits`, unfinished).
5. Then: officer career ambitions (a wish of the owner), the studying balance point, `drizzle-orm` and `zod`, tablet layout.
6. Open: no spoken lines recorded (needs credit approval); music not judged by ear.

## Definition of done
The owner can play from the opening to the end of the campaign without help, on a phone and a desktop, `verify:full` passes on the exact head, Kilo accepts, owner decides about release.

## Cautions
- Port 5000 is the owner's live local game, 5020 a frozen playtest, 5050 Kilo's QA game, 5070 the owner's onboarding game, 5080 the new-look game, 5090 the living-command game, 5100 the frozen performance candidate, 5200 the performance trial, 5210 the officer demonstration, 5300 the integrated game. Do not restart or reset them.
- The integrity and payment branches stay **unpushed**: the repository is public. Backups are in the local `testLM/backups/` folder.
- Draft PRs #302 (held) and #365–#368 are unmerged. Merging to `main` rebuilds the public website.

### Saved research

These links pin preserved snapshots. Treat experimental results as research until independently verified in the game.

- [Database performance lab](https://github.com/KudbeeZero/FRONTIERNeXt/tree/1feb5b7ae393a9e85daa7a9b79e71b455c248986/FRONTIER_AUDIT_OUTPUT/DATABASE_PERFORMANCE_LAB)
- [Tokenomics V2](https://github.com/KudbeeZero/FRONTIERNeXt/tree/f2b854b80cb0a632375ab2c1c16d87d2ac6d5bea/FRONTIER_AUDIT_OUTPUT/TOKENOMICS_V2) and [V3](https://github.com/KudbeeZero/FRONTIERNeXt/tree/f2b854b80cb0a632375ab2c1c16d87d2ac6d5bea/FRONTIER_AUDIT_OUTPUT/TOKENOMICS_V3)
- [Battle loss investigation](https://github.com/KudbeeZero/FRONTIERNeXt/blob/34f769a7997263b2b98f32b71fb4d69eef67d84f/BATTLE_LOSS_FORENSICS.md) and [player experience](https://github.com/KudbeeZero/FRONTIERNeXt/blob/34f769a7997263b2b98f32b71fb4d69eef67d84f/PLAYER_EXPERIENCE_SCORECARD.md)
- [Phase 12 audit archive](https://github.com/KudbeeZero/FRONTIERNeXt/tree/98cc8e9bd0653e426f36715b90ed7583dfffdb46/FRONTIER_AUDIT_OUTPUT) contains mixed work. Inspect individual files before reuse.

### AI Civilization Engine (partly built, 2026-12-25)

Owner directive received; plan in [FRONTIER_AI_CIVILIZATION_PLAN.md](./FRONTIER_AI_CIVILIZATION_PLAN.md), roadmap Phase 27. Research runs in a private sibling workspace (`FRONTIER_AI_CIVILIZATION/`); the repo gets only sanitized, flag-gated units AI-01…AI-10, within the PR limits below. Built and merged: #345–#348 (see above); AI rules stay off by default. First facts (live, read-only): AI hold 2,436 of 21,000 parcels, 0 ASCEND, 0 Officers; `commandAuthority` lets any AI attack; `deployAttack` enforces cooldown and caps for humans only. AI-02 step 1 merged (#354); AI-01 is next (both touch `launchAttack`). Owner decision open: whether the retired 2026-12-23 retaliation exception returns in AI-02 step 2.

## 🛑 HARD RULES / off-limits (absolute)
- No funds/ASA/transfer code toward mainnet without **`/mainnet-gate` PASS + `algo-auditor` PASS** (both required).
- **No production database change, merge or deploy without the owner's explicit go-ahead.**
- **Don't merge `wip/atomic-purchase`**; nothing in `ops/kestra/` may point at mainnet.
- Don't reintroduce mock/demo data into plot/HUD surfaces (they are live, server-driven).
- Don't change globe/combat/canvas behavior outside a scoped, audited unit.
- **Standing mainnet-gate item:** `VITE_DEV_MODE` + `DEV_LOGIN_ENABLED` ship `'true'` in prod `fly.toml`. This is deliberate for TestNet; M3-4 is the exit path.
- **Do NOT unify `mem.ts`/`db.ts`** game methods (combat/economy divergence risk).
- Pre-deploy: migrations through `0024` applied (`0017`, `0018` by hand, in order); `VITE_TEST_GLOBE` reads `false`; keep `SESSION_SECRET` stable.
- **Standing owner directive:** proceed from the written plan without asking per step; HARD RULES remain absolute.
- **AI land acquisition is slow and bounded (owner, 2026-12-25):** each AI faction buys at most 6 plots a day, at least 2 h apart; all AI together hold at most 25% of buyable land, each faction at most a quarter of that; cost rises with holdings; the AI never buys into the last 50% of free land (human reserve). Existing land is never confiscated. Spec: `docs/FRONTIER_AI_CIVILIZATION_PLAN.md` Phase D.
- **No AI subplot integration (owner, 2026-12-25):** the AI never buys, builds on, strikes or owns subplots. Subplots stay human-only until a separate owner-approved design.
- **AI rules ship behind a flag that defaults off**; evidence uses membership/ownership at the time of the event, never today's value.
- At most two independent open PRs into `main`, or up to five as a GitHub stack (drafts count; docs/PR_RULES.md §1); beyond that needs explicit owner approval. Never commit to `main` directly; never over-claim — say "untested" when untested.
