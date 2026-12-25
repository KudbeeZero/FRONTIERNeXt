# 2026-12-24 — AI governance: pure candidate rules (Unit 2, tests + pure module only)

## Scope
`shared/aiGovernance.ts` + `shared/aiGovernance.spec.ts`. **Nothing imports the module.** No wiring, no migration, no change to any economic parameter on the persistent game. Owner approved exactly this scope as a draft PR.

## What is in it
- `authorizeAttack`: candidate military rules (affiliated target, last plot, recovery shield, attacker cooldown, per-faction and global in-flight caps, affordability, human cooldown and loss recovery when `humanProtection` is on) plus one addition, `OFFICER_UNAVAILABLE`, active only when `flags.requireOfficer` is set. First failing rule is the reason; `allFailures` lists all in order.
- `officerCommissionCost` / `canCommissionOfficer`: 100 iron, 50 fuel, 10 crystal from earned stock; at most three. No mint, wallet or ASCEND.
- `mayExpand` / `territoryCaps` / `expansionCost` with four presets (`today`, `strict`, `progressive`, `humanFirst`). Forward-only: a faction above a cap is blocked from buying more and keeps what it has.
- Numbers mirror the research lane's candidate constitutions (private research folder `FRONTIER_AI_CIVILIZATION`: military R1-R9, territorial presets A-D, decision D = human-first); the research simulations and the replay of the 411 observed attacks live there, not in this repo.

## Deliberate differences from the research lane's candidate (decisions for the owner)
- One active attack per faction (owner directive for Unit 2A); the research candidate used two.
- The last plot is protected for human targets too, regardless of `humanProtection`; the research candidate protected AI targets only.
- Added rules: DUPLICATE_ACTION (idempotency key), OFFICER_UNAVAILABLE (flag), and NEW_PLAYER_SHIELD (48 h), OFFLINE_TARGET (10 min), PILE_ON (a second faction within an hour), all three under `humanProtection`.
- A check is not a commit: atomic authorization (Officer lock, in-flight slot, debit, action id in one transaction) is a wiring task and is stated in the module header.

## Evidence
- Spec written first and run red (module missing), then green: 25 tests (boundary tests to the millisecond/hour, rule order, purity, the "today's cap lets four AI own every buyable plot" theorem, the human-first caps 4,934 / 1,233, no faction frozen on day one). The rules added after the independent review (one active attack, human last plot, duplicate action, new-player/offline/pile-on, future clock stamps) were written together with their tests, not observed failing first.
- Not tested here (needs wiring): atomic launch, restart at write boundaries, concurrent last-slot claims, notifications.

## Next (each its own reviewed PR, owner approval for any activation)
1. Shadow mode wiring that logs would-be denials without blocking. 2. Persistent military expenditure ledger (additive migration). 3. Seven-day shadow run on a disposable copy of the playtest DB. 4. Personalities, maintenance, supply adjacency. 5. Activation behind a flag with backup and rollback.
