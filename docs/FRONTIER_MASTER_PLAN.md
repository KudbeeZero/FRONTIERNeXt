# FRONTIER — Master Plan (gameplay foundation)

Written 2026-12-19 against branch `feat/living-territory`. Nothing described as
"on the branch" is on `main` or deployed. The unit-by-unit queue stays in
[FRONTIER_MASTER_ROADMAP.md](./FRONTIER_MASTER_ROADMAP.md); this document covers
what the game is now, what is missing, and the order to close the gaps.

---

## 1. Current implementation status

### Already on `main`
- A 3D planet of 21,000 plots, four factions, AI turns, plot purchase with NFT
  delivery, mining, upgrades, attacks, weapons, markets, trade, commanders.
- Wallet sign-in (Algorand), server sessions, rate limits, idempotency guards.

### Added on the branch

| Area | State | How it was checked |
|---|---|---|
| Living Territory: terrain, six buildings, levels, costs, timers, power, storage caps, lazy production, collect | Working | Unit tests, real-Postgres tests, built in a browser |
| First-steps tutorial (6 steps) | Working | Completed in a browser |
| Buildings drawn on the planet | Working; small even at closest zoom | Browser screenshots |
| Commander inside the Tactical AI Terminal (rules, faction voices, history, briefings, action buttons) | Working | Unit tests and browser |
| Atomic purchase (payment + opt-in + NFT in one group) | Working on the local chain | Two players bought plots; group, balance and holding read from the chain |
| Simultaneous spending protection (player rows locked before spending) | Working | 19 race tests on real Postgres |
| Local environment: one command, local chain, local database, test players, dev panel | Working on Windows + WSL | Repeated start/stop |

### Not verified
- Signing with a real wallet app (Pera, Defly): local test players sign through
  the dev panel's endpoint instead.
- Any of this on TestNet or production.
- "Reset world" against a database holding data.
- Sound and typing effects in the terminal.

---

## 2. Missing gameplay systems

In rough order of value to a player:

1. **A reason to hold territory together.** Bases produce, but resources only
   feed more buildings and the existing combat. There is no demand for food, no
   upkeep, and no trade between bases.
2. **Buildings in combat.** Buildings give no defence, cannot be damaged, and do
   not change hands. Winning a battle reduces influence; it never changes a
   plot's owner.
3. **Expansion goals.** No adjacency bonus, regions, or faction control score.
4. **Research tree.** Research is a currency for levels, not a set of choices.
5. **Alliances and messaging** between players.
6. **Seasons and win conditions** that reset or rank the map.
7. **Onboarding after the first six steps.**
8. **On-chain record of buildings and upgrades** (roadmap M2-4) and weapon NFT
   claim (M2-5).

---

## 3. Architecture and scalability requirements

**Shape.** React + three.js client; Express + WebSocket server; Postgres through
Drizzle; Algorand through algosdk. Game rules used by both sides live in
`shared/` as pure functions, so a timer or a cost cannot differ between them.

**What holds up as players grow**
- Production is computed when read (`settle`), so idle bases cost nothing and
  offline time cannot be claimed twice.
- Spending runs in a transaction that locks the player row first.

**What will not**

| Problem | Measured / observed | Requirement |
|---|---|---|
| `/api/game/state` returns the whole world | 14.8 MB per request on a near-empty local world, not compressed | Send static plot data once, then changes only; compress; add paging by region. Do this before inviting more players |
| `/api/territory-map` returns every base | Small today | Bound by region once bases number in the thousands |
| Each base is drawn as separate meshes | Fine for tens | Instanced meshes before thousands |
| One server process runs AI turns and timers | By design today | A single worker (or lock) before running more than one instance |
| Rate limits and nonces in memory without Upstash | Existing behaviour | Set Upstash before a second instance |

---

## 4. Blockchain versus server responsibilities

| On chain | On the server (Postgres) |
|---|---|
| ALGO payment | Plot ownership used by gameplay |
| Plot NFT (one per plot) and who holds it | Resources, buildings, timers, construction |
| ASCEND and faction tokens | Battles, AI, events, commander history |
| Atomic group tying payment to delivery | Reservations, purchase records, reconciliation |

Rules:
- The server is the authority for gameplay. The client never states a balance, a
  price or a timer.
- A purchase is complete only when the chain confirms the group **and** the
  database records the owner. Anything in between is repaired by reconciliation
  (on startup and on demand).
- Free starter territories are database-only. They have no NFT and must be
  labelled that way wherever they appear.
- There are no smart contracts in this repository. Atomic groups are a native
  Algorand feature.

---

## 5. Multiplayer and economic design

**Today.** Players share one planet. They see each other's plots, can attack
them, and can trade and bet through the existing screens. The commander reports
neighbours within 4° and incoming attacks.

**Economy now**
- Two resource pools touch: the older mining loop and territory production both
  pay into the same player inventory.
- Sinks: buildings, upgrades, attacks, weapons. Food has almost no sink.
- Storage caps (100 + 200 × HQ + 400 × warehouse) limit what offline time can
  earn.

**Decisions the owner needs to make**
1. Should the older mine/upgrade buttons remain beside the new base panel? Two
   ways to do the same thing will confuse new players.
2. Decided: one free starter territory per eligible new player, on the local
   stack only for now. Before a public server offers them, design who is eligible
   and how to stop one person claiming many through extra wallets.
3. Should buildings affect combat? This changes balance and needs its own unit.
4. What gives food its value?

**Balance is untested.** Rates, costs and timers are first guesses that make the
loop playable in minutes.

---

## 6. Development milestones and dependencies

| # | Milestone | Depends on | Done when |
|---|---|---|---|
| G0 | Owner plays the local build and decides on merge | — | Decisions in section 5 answered |
| G1 | Merge Living Territory to `main` | G0; migration `0017` applied by hand to the target database; security review | CI green; TestNet click-through |
| G2 | Atomic purchase on TestNet | G1; funded TestNet wallets; `/mainnet-gate` rules observed; real wallet signing tested | A real wallet buys a plot; chain and database agree after restart |
| G3 | State payload reduction | — | First load and refresh are a small fraction of 14.8 MB |
| G4 | One economy: merge or retire the old mine/upgrade path | G0, G1 | One set of buttons |
| G5 | Buildings in combat, food upkeep | G4 | Specified, tested, balanced in play |
| G6 | Regions, alliances, seasons | G3, G5 | — |
| G7 | MainNet readiness | Roadmap M3 items; `/mainnet-gate` PASS and `algo-auditor` PASS | Both passes recorded |

---

## 7. Security and testing requirements

**In place on the branch**
- LocalNet refuses to start unless chain and database are on this machine, and
  refuses a node that reports a public network.
- Dev endpoints need `APP_ENV=local`, a non-production build, LocalNet, and a
  request from this machine (address, host and origin). Otherwise they answer 404.
- Each database is stamped with its environment and refuses another.
- With atomic purchase on, the older purchase route answers 409, so it cannot
  give a plot without payment.
- The commander offers actions and never runs them; it has no path to spend,
  transfer or attack.

**Required before merge or production**
- [ ] Apply `migrations/0017_living_territory.sql` (no auto-migration runs).
- [ ] `/security-pass` over the new routes and the purchase flow.
- [ ] Before offering free starters publicly: eligibility and abuse controls
  (section 5).
- [ ] Rotate the GitHub token exposed in history (standing owner item).

**Testing rules**
- Every behaviour change has a test that failed before it.
- Database behaviour is tested against real Postgres (`test:db:local` builds a
  throwaway one; some older specs drop tables, so never point them at data).
- Money paths are checked by reading the chain, not the server's reply.
- Interface changes are looked at in a browser, desktop and phone.
