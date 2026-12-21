# 2026-12-21 — Morale penalty: one definition, live 15%

**Change (PR #306):** `MORALE_ATTACK_PENALTY` is defined once in `shared/schema.ts` (0.15). The engine's `tuning.ts` re-exports it, the in-memory storage path uses it, and the War Room label derives from it. The 0.25 duplicate is removed.

**History:** the engine has used 0.15 since the initial commit (400608c). Every recorded battle was resolved at 0.15. Snapshots recorded before this change carry `debuff.morale` value `75`, and new ones carry `85`. Both are labels. Replay re-applies the current constant from the moraleDebuff flag, so no migration is needed.

**Known risks (not changed here):**
- `repair.sh` (a tracked Replit script) contains full stale copies of `shared/schema.ts` and `server/storage.ts` with the 0.25 constant. Running it would restore the old value. Recommend deleting it; owner decision.
- Changing `MORALE_ATTACK_PENALTY` now changes how stored battles replay. It is a version decision.

**Verification:** a behavioural regression test (`server/storage/morale.mem.spec.ts`) covers the in-memory and engine paths. A mutation (in-memory back to 0.75) makes two of its three tests fail. The server suite and `tsc` pass.
