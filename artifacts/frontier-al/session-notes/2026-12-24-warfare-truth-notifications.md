# 2026-12-24 — Warfare truth and notifications (Unit 1)

## Play
Run a local stack with two players. Player A strikes one of player B's subplots (Land → plot → subplot → Strike).
- **A (attacker):** live toast ("Subplot captured" or "Subplot strike repelled"); War Room → Subplots tab (new items marked); "Show plot #N" flies to the plot.
- **B (defender), online:** live toast ("Subplot lost" or "Subplot defended").
- **B offline:** on return the Commander's report has a "Subplot battles" section with "Show Plot #N". Dismissing it marks B's side seen.
- Mobile: the BATTLES screen has a "Subplot battles" section.

## Changes
- Main-plot raids never change `parcels.owner_id` (unchanged). Wording changed everywhere from capture/took/lost to raid/won/repelled/held: Commander welcome report and memories, replay log, GAME_MANUAL. ASCEND influence deferral untouched.
- Migration `0023_subplot_battle_records.sql` (additive): one durable row per resolved subplot strike (battle id is the PK, so replays are idempotent), per-side `*_seen_at`. Written in the strike transaction with a `game_events` row for activity history.
- Server: `server/war/subplotRecords.ts`; private `subplot_war_notice` WS message to the two parties only (`sendToPlayers`); `GET /api/players/:id/war-notices`, `POST …/ack`, both under `assertPlayerOwnership`.
- Privacy: both sides' strike powers are stored but never read back or sent (found by the API check; DB test pins it).
- Client: `useWarNotices` (dedupe by battle id, refetch on every socket open so an offline defender recovers and reconnects do not duplicate); War Room Subplots tab; BattlesPanel section; welcome report section; `war-notices` added to the private cache roots.
- Not changed: ownership transfer rules, occupation economics, NFTs, funds. A successful subplot strike still transfers that subplot (existing behavior).

## Evidence
- Tests: `shared/subplotWar.spec.ts` 7; commanderMemory + replayLog specs 26 (33 total with the above); `server/war/subplotRecords.db.spec.ts` 7 on a throwaway Postgres (record per strike, ownership matches outcome, offline defender has the record, bystander none, per-side ack, replay idempotent, no power leak, refused strike no record, 6 main-plot raids keep owner); welcome-report test +1.
- Live lab (disposable embedded Postgres :5611, server :5110, two players): attacker reading defender's notices 403; bystander ack 403; no auth 401; per-side ack verified.
- Screenshots (outside the repo): `FRONTIER_EVIDENCE/warfare-truth-notifications/01…08` (desktop both sides, offline return report, Show Plot navigation, mobile defender report, mobile attacker Battles).
- Honest gaps: a mobile defender live toast and mobile War Room list screenshots were not retained; the "never says took/lost" wording test was not observed failing first.
