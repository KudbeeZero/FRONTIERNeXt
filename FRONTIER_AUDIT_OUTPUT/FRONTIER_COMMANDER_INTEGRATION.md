# FRONTIER Commander Integration Review

**Reviewer:** Kilo (independent code reviewer)
**Branch:** `fix/duplicate-asa-plot-mint` @ `06483dd`
**Scope:** Commander system across server, client, shared schema, and blockchain

---

## 1. Commander Implementations Found

The game has **multiple disconnected Commander implementations**:

| Implementation | File | Purpose | Status |
|---|---|---|---|
| **CommanderAvatar type** | `shared/schema.ts:648-659` | In-game commander object (tier, attackBonus, defenseBonus, specialAbility, lockedUntil, totalKills) | Active |
| **COMMANDER_INFO constants** | `shared/schema.ts:661-669` | Tier definitions (sentinel/phantom/reaper) with mint cost, base attack/defense bonus, max concurrent attacks | Active |
| **Commander NFT minting** | `server/routes.ts:2449` (mint-avatar), `services/chain/commander.ts` (mintCommanderNft) | On-chain ASA mint via admin custodian wallet | Active server-side |
| **Commander ownership** | `players.commanders` array + `players.commander` (active) + `players.activeCommanderIndex` | Player roster and active selection | Active |
| **Commander Panel UI** | `client/src/components/game/CommanderPanel.tsx` | Mint, select, attack, drones, satellites, NFT claim | Active client-side |
| **Tactical AI Terminal** | `territory/routes.ts` + `commanderMessages` table | AI faction briefings and command history | Active server-side |
| **Commander portraits/images** | `COMMANDER_INFO[].imageKey` + `nftImages.ts` | Visual representation | Partially |
| **Commander battle participation** | `deployAttack` (db.ts:1474) locks commander for COMMANDER_LOCK_MS (12h), applies attackBonus | Commander deploys in attacks | Active |
| **Special attacks** | `executeSpecialAttack` (db.ts:1716) requires commander tier check | Orbital strike, EMP, siege, sabotage | Active |
| **Commander history** | `commanderMessages` table (migration 0017) | Tactical terminal message history | Active |
| **Commander battle record** | `battles.commanderId` + `BattleResultCard` | Tracks which commander fought | Active |

---

## 2. Integration Matrix

| Gameplay System | Commander Integrated? | Evidence | Gap |
|---|---|---|---|
| Attack launch | **Yes** — commander required (db.ts:1499), attackBonus applied (db.ts:1544), locked for 12h (db.ts:1546) | `deployAttack` checks `attackerCommanders.length === 0` | None |
| Attack concurrent limit | **Yes** — `maxConcurrentAttacks` from COMMANDER_INFO (db.ts:1509-1526) | Tier-gated simultaneous attacks | None |
| Special attacks | **Yes** — `requiredTier` check (db.ts:1735), `attackBonus × damageMultiplier` (db.ts:1750) | Tier-gated special attacks | None |
| Battle defense | **No** — `defenseBonus` (COMMANDER_INFO, CommanderAvatar) never used in resolve.ts | Defender gets no commander bonus | **P1 Gap** |
| Kill progression | **No** — `totalKills` incremented (db.ts:1790) but never used for rank/bonus | Kills are cosmetic | **P3 Gap** |
| NFT delivery | **Partially** — commander NFT delivery endpoint exists (`/api/nft/deliver-commander/:commanderId`) but client integration unconfirmed | Server endpoint present | Client UI unconfirmed |
| Weapon NFT | **No** — weapon delivery endpoint added (routes.ts:2934) but no commander-weapon linkage | Weapons separate from commanders | **P1 Gap** |
| Economic bonus | **Partially** — no direct ASCEND bonus from commander; commander only affects combat | No economy impact | Design gap |
| Experience/leveling | **No** — no XP system; tier is fixed at mint | Commander never evolves | **P3 Gap** |
| Portrait/appearance | **Partially** — `imageKey` in COMMANDER_INFO but no unique appearance system | Static tier images only | **P3 Gap** |
| Strategic memory | **No** — `commanderMessages` is AI terminal only, not per-commander memory | No commander-specific history | **P3 Gap** |
| ASA-linked ownership | **Yes** — commander NFTs are ASA assets minted by admin wallet | `commanderNfts` table tracks assetId | None |

---

## 3. Does Selecting an NFT Commander Change Every Relevant System?

**No.** Selecting a Commander (setting `players.commander` / `activeCommanderIndex`) affects:

- ✅ Attack launch (required gate)
- ✅ Attack power (attackBonus applied)
- ✅ Concurrent attack limit (maxConcurrentAttacks)
- ✅ Special attack eligibility (requiredTier)
- ✅ Commander lock during attack (12h)
- ✅ Kill tracking (totalKills incremented)

But does NOT affect:

- ❌ Battle defense (defenseBonus unused)
- ❌ Resource production (no commander economy bonus)
- ❌ Mining yield (no commander bonus)
- ❌ Construction cost or speed (no commander bonus)
- ❌ NFT delivery (weapon NFT delivery not linked to commander)
- ❌ Progression (no XP/leveling from kills)

---

## 4. Genesis Protocol Readiness Assessment

| Genesis Feature | Current State | Integration Path |
|---|---|---|
| Permanent Commander identity | `players.commanders[]` with `id`, `mintedAt` — persistent | Already satisfied |
| Genetic attributes | None — tier is fixed (sentinel/phantom/reaper) | Add `genes` JSONB field to CommanderAvatar |
| Bloodlines | None — no parent/child relationship | Add `parentId`, `generation` fields |
| Evolution | None — tier fixed at mint | Add `level`, `experience`, `evolveTo` fields |
| Skill trees | None — specialAbility is a string | Add `skills` JSONB, `skillPoints` |
| Experience | `totalKills` tracked but unused | Wire kills → XP → level → skill points |
| Ancestry | None | Add lineage tracking via parentId |
| Unique appearance | Static `imageKey` per tier | Add `appearance` JSONB (colors, parts) |
| Strategic memory | `commanderMessages` is AI-terminal only, not per-commander | Add `commander_logs` table per commander |
| ASA-linked ownership | Commander NFTs are ASAs owned by player wallet | Already satisfied |

---

## 5. Recommended Integration (Without Breaking Existing Ownership)

1. **Add `defenseBonus` to battle resolution** — `resolve.ts` should accept defender commander and add `defenseBonus` to defender power. Zero breaking change; existing commanders get defense value retroactively.

2. **Add `totalKills` → progression** — Convert kills to commander XP; add `level` field; apply small bonuses per level. Existing commanders start at level 1 with their current kills converted.

3. **Add `genes`/`appearance` JSONB** — Backward compatible; existing commanders get default/random genes.

4. **Link weapon NFTs to commanders** — Add `commanderId` to weapon ownership or weapon loadout; weapon damage bonus from equipped commander.

5. **Add commander economy bonus** — Small ASCEND yield bonus per owned plot based on commander tier. Does not break existing balances; applies going forward.

6. **Commander NFT delivery UI** — Client button to claim commander NFT after mint (mirrors weapon delivery pattern).

**Risk:** All changes are additive (new fields, new bonus paths). No existing data is modified or invalidated.
