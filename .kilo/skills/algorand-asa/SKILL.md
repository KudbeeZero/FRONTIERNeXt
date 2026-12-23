---
name: algorand-asa
description: "Algorand and ASA integration for FRONTIER: 1-of-1 ASA Commander NFTs (admin custody, opt-in delivery, ARC-3 metadata), ASCEND fungible token (ASA 755818217 on TestNet), land purchase with ALGO + replay guard, verifyAlgoPayment with algod round confirmation, MainNet config requires explicit ALGOD_URL/INDEXER_URL/ASCEND_ASA_ID, TestNet/LocalNet network identity discrepancy, freeze/clawback enabled on TestNet, disabled on MainNet. Use for blockchain, NFT, ASA, and on-chain payment questions."
---

# Algorand & ASA Integration Skill

## Commander NFT (1-of-1 ASA)

| Property | Value |
|----------|-------|
| Asset type | 1-of-1 Algorand ASA (decimals: 0) |
| Total supply | 1 (non-fungible, unique) |
| Custody model | Admin holds after minting; buyer opts in, then calls deliver |
| Metadata URL | `baseUrl/nft/metadata/commander/{commanderId}#arc3` |
| Asset name | `FRONTIER {TIER} #{shortId}` (max 27 chars, ASA limit 32 bytes) |
| Unit name | `CMDR` |
| Freeze/Clawback | Disabled on MainNet (tradeable); enabled on TestNet (recovery) |
| Idempotency | DB row checked before mint; duplicate mint refused |

### Mint Flow
1. Admin creates ASA, holds in custody
2. Player pays ASCEND + ALGO network fee (~0.001 ALGO), DB records pending delivery
3. Buyer opts into the ASA with their wallet
4. Admin transfers ASA to buyer, DB updates owner
5. Secondary trade: MainNet freely tradeable; TestNet admin-controlled

### Commander Mint Costs (ASCEND)
| Tier | Test | Production |
|------|------|------------|
| Sentinel | 10 | 50 |
| Phantom | 25 | 150 |
| Reaper | 50 | 400 |

## ASCEND Fungible Token

| Property | Value |
|----------|-------|
| ASA ID | 755818217 (TestNet) |
| Unit name | ASCEND |
| Use case | Commander minting, special attacks, terraforming |
| Not ARC-3 | ASCEND is fungible, not per-unit NFT metadata |

## Land Purchase

- Paid with ALGO (on-chain TestNet payment)
- `verifyAlgoPayment` verifies on-chain with replay protection
- `redeemed_payments` primary key prevents double-spend
- Plot mints as ARC-3 NFT after payment verified

## Network Identity (IMPORTANT)

**Discrepancy**: Server reports `"network": "Algorand TestNet"` even when running locally.
- Root cause: `APP_ENV` unset → `appEnv()` returns null → defaults to testnet
- Commander ASAs minted locally are actually on **TestNet**, not LocalNet
- TestNet keeps freeze/clawback roles (for recovery during development)
- Commander UI should display network badge from `/api/economics` `network` field, not inferred from server config

## ARC-3 Metadata Standard

- Standard field: `"standard": "arc3"` (NOT "AR-3")
- Metadata URL ends with `#arc3`
- Immutable origin fields: commander_id, tier, origin_archetype, origin_dna, minted_at, minted_by, original_owner, network
- No PII on-chain: only wallet address + commander metadata
- DNA values in metadata = genesis only (immutable); current evolved DNA is off-chain

## MainNet Configuration

Requires explicit:
- `ALGOD_URL`
- `INDEXER_URL`
- Pinned `ASCEND_ASA_ID`
- Rejects unknown network names
- ASCEND ASA auto-creation refused off LocalNet

## Files

- `server/services/chain/commander.ts` — mintCommanderNft, transferCommanderNft
- `server/services/chain/commanderAsaLookup.ts` — Commander ASA URL lookup
- `server/services/chain/land.ts` — Land NFT ASA
- `server/services/chain/weapon.ts` — Weapon NFT ASA
- `shared/schema.ts:644` — CommanderTier type (sentinel/phantom/reaper; NEEDS architect/diplomat)
- `shared/economy-config.ts:121` — Commander mint costs
- `server/routes.ts:1247-1290` — Commander NFT metadata endpoint (ARC-3)
- `server/routes.ts:2930-2987` — Weapon NFT delivery endpoint
- `FRONTIER_AUDIT_OUTPUT/COMMANDER_ASA_ARCHITECTURE.md` — ASA architecture design
- `FRONTIER_AUDIT_OUTPUT/COMMANDER_SECURITY_FOLLOWUP.md` — Proxy allowlist + TestNet identity