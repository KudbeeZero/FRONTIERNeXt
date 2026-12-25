# 2026-12-25: a rate change no longer rewrites past production

**Defect (reproduced on Postgres).** A base's production is computed when it is needed, from the plot's current yield, richness and biome. Nine
paths changed one of those without settling the base first, so the new rate also applied to the hours before it: yield upgrade, mine upgrade
(richness), data centre, sabotage, the end of a sabotage, terraform (boost, biome, corruption) and orbital events. A sabotage also cut what was already
produced; an upgrade also paid extra for the past. Two changes at once could overwrite each other, and a collection that waited for a change used the old rate.

**Fix.** `server/territory/rateChange.ts` locks the base and then the plot, and settles with the old rate in the same transaction as the change. A collection
now locks the base before it reads the plot. An orbital event is applied and marked resolved in one transaction, so it cannot be applied twice.
Rates, prices, ASCEND amounts and past balances are not changed.

**Tests.** `server/territory/rateChange.db.spec.ts`: 15 on real Postgres; 11 failed before.

**Not covered.** The in-memory storage (development without a database) still has the defect. The retired per-plot Mine action, which lowers richness, is
not changed because no route reaches it.

**Found, not changed (a game-rule decision).** Several sabotages halve the yield several times, but their end doubles it only once, so the plot stays
weaker for good. The end also cuts any yield above 2.0 down to 2.0.
