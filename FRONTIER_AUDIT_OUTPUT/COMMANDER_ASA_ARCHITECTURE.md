# FRONTIER — Commander ASA Architecture

**Design Document** | Phase 6A | Architecture Only | No Code Changes | No Blockchain Transactions

---

## 1. Overview

The Commander NFT is a 1-of-1 Algorand ASA (Standard Asset) that proves ownership of a Commander identity. This document defines how Commander DNA, progression state, and gameplay history are integrated with the ASA while keeping:

- **Permanent Commander identity** on-chain (immutable origin)
- **Evolving off-chain gameplay state** (DNA shifts, experience, specialization)
- **Verifiable progression checkpoints** (prestige, legacy traits)
- **Metadata integrity** (ARC-3 compliant)
- **Ownership verification** (wallet-bound)
- **Transfer and custody rules** (admin custody → buyer delivery → secondary trade)
- **History retained after transfer** (optional off-chain record)
- **Private player information excluded from transfers** (no PII on-chain)

**No minting, no transactions, no contract deployment.** This is a design document only.

---

## 2. Existing Commander NFT Architecture (Read-Only)

Current implementation (`server/services/chain/commander.ts`):

| Aspect | Current Design |
|--------|---------------|
| Asset type | 1-of-1 Algorand ASA (decimals: 0) |
| Total supply | 1 (non-fungible, unique) |
| Custody model | Admin holds after minting; buyer opts in, then calls deliver |
| Metadata URL | `baseUrl/nft/metadata/commander/{commanderId}#arc3` (ARC-3) |
| Asset name | `FRONTIER {TIER} #{shortId}` (max 27 chars, ASA limit 32 bytes) |
| Unit name | `CMDR` |
| Freeze/Clawback | Disabled on MainNet (tradeable); enabled on TestNet (recovery) |
| Idempotency | DB row checked before mint; duplicate mint refused |
| Note field | `FRONTIER Commander NFT {tier} #{shortId} - {network}` |

### 2.1 Commander Tiers (Existing)

| Tier | Mint Cost (ASCEND, test/prod) | Attack Bonus | Defense Bonus | Special Ability | Max Concurrent Attacks |
|------|------------------------------|--------------|---------------|-----------------|----------------------|
| Sentinel | 10 / 50 | 10 | 10 | Fortify | 1 |
| Phantom | 25 / 150 | 18 | 6 | Cloak | 2 |
| Reaper | 50 / 400 | 30 | 5 | Annihilate | 3 |

---

## 3. Commander Genesis ASA Design

### 3.1 On-Chain Data (Immutable, Stored in ASA Metadata)

The ASA metadata (ARC-3 JSON) stores only **immutable origin attributes**. These never change:

| Field | Type | Description | Immutable? |
|-------|------|-------------|------------|
| `commander_id` | string | UUID from CommanderAvatar.id | Yes |
| `tier` | string | "sentinel" \| "phantom" \| "reaper" | Yes |
| `origin_archetype` | string | "sentinel" \| "phantom" \| "reaper" \| "architect" \| "diplomat" | Yes |
| `origin_dna` | object | The 10 DNA trait values at genesis | Yes |
| `minted_at` | number | Unix timestamp of mint | Yes |
| `minted_by` | string | Admin wallet address | Yes |
| `original_owner` | string | First buyer's Algorand address | Yes |
| `network` | string | "testnet" \| "mainnet" | Yes |

**Metadata URL pattern**: `https://api.frontierprotocol.app/nft/metadata/commander/{commanderId}#arc3`

### 3.2 Off-Chain State (Evolving, Stored in Game DB)

The following gameplay state is stored **off-chain** in the Frontier game database, keyed by `commanderId`:

| Field | Type | Description | Stored On-Chain? |
|-------|------|-------------|------------------|
| `dna_traits` | object | Current 10 DNA trait values (may evolve from origin) | No |
| `experience` | number | Total XP earned | No |
| `level` | number | Calculated from XP | No |
| `mastery_tier` | string | "novice"\|"veteran"\|"elite"\|"legendary"\|"mythic" | No |
| `specialization_points` | number | Unspent specialization points | No |
| `specializations` | object | Branch → level mapping | No |
| `special_ability_slots` | number | Unlocked ability slots (1–3) | No |
| `total_kills` | number | Cumulative battle kills | No |
| `battles_won` | number | Cumulative battle wins | No |
| `battles_lost` | number | Cumulative battle losses | No |
| `territories_captured` | number | Territories captured by this Commander | No |
| `territories_lost` | number | Territories lost while this Commander was active | No |
| `prestige_count` | number | Number of times this Commander has prestiged | No |
| `legacy_traits` | array | Legacy traits earned (carry across prestiges) | No |
| `locked_until` | number | Timestamp until Commander is unlocked after battle | No |
| `history` | object | CommanderHistory record (see Progression doc) | No |
| `last_updated` | number | Timestamp of last state change | No |

### 3.3 Metadata Schema (ARC-3)

```json
{
  "standard": "arc3",
  "description": "FRONTIER Commander NFT — One persistent identity. One evolving history.",
  "attributes": [
    { "trait_type": "Commander ID", "value": "cmd-uuid-here" },
    { "trait_type": "Tier", "value": "Sentinel" },
    { "trait_type": "Archetype", "value": "Guardian of the Perimeter" },
    { "trait_type": "DNA Intelligence", "value": 55 },
    { "trait_type": "DNA Leadership", "value": 60 },
    { "trait_type": "DNA Aggression", "value": 45 },
    { "trait_type": "DNA Loyalty", "value": 50 },
    { "trait_type": "DNA Adaptability", "value": 40 },
    { "trait_type": "DNA Engineering", "value": 50 },
    { "trait_type": "DNA Logistics", "value": 50 },
    { "trait_type": "DNA Diplomacy", "value": 45 },
    { "trait_type": "DNA Tactical Awareness", "value": 50 },
    { "trait_type": "DNA Resilience", "value": 55 },
    { "trait_type": "Genesis DNA", "value": "true" },
    { "trait_type": "Minted At", "value": 1797900000000 },
    { "trait_type": "Network", "value": "TestNet" }
  ],
  "properties": {
    "image": "https://api.frontierprotocol.app/nft/images/commander/sentinel",
    "animation_url": null,
    "external_link": "https://frontierprotocol.app/commander/cmd-uuid-here"
  }
}
```

**Important**: DNA values in metadata reflect **genesis DNA only** (immutable). Current evolved DNA is off-chain. This prevents metadata from needing updates on every DNA shift.

---

## 4. Progression Checkpoints

Progression milestones that create verifiable checkpoints:

| Checkpoint | Trigger | On-Chain Record | Off-Chain Record |
|------------|---------|-----------------|------------------|
| Commander Minted | ASA created | ASA metadata (immutable origin) | DB row created |
| First Battle | Commander participates in battle | None | History updated |
| Veteran Tier | XP ≥ 5,000 | None | Mastery tier updated |
| Elite Tier | XP ≥ 20,000 | None | Mastery tier updated |
| Legendary Tier | XP ≥ 50,000 | None | Prestige eligibility |
| Mythic Tier | XP ≥ 100,000 | None | Mastery tier updated |
| 1st Prestige | Level 50+, prestige action | None | Legacy trait #1 granted |
| 2nd Prestige | Level 50+, prestige action | None | Legacy trait #2 granted |
| 3rd Prestige | Level 50+, prestige action | None | Legacy trait #3 granted |
| 4th Prestige | Level 50+, prestige action | None | Legacy trait #4 granted |
| 5th Prestige | Level 50+, prestige action | None | Legacy trait #5 (Immortal) |

**Verification**: Checkpoints are verifiable by querying the game DB. The ASA itself does not need to be updated for progression — only the DB record changes.

---

## 5. Ownership Verification

### 5.1 Chain-of-Custody

1. **Mint**: Admin account creates ASA, holds in custody
2. **Purchase**: Player pays ASCEND + ALGO network fee, DB records pending delivery
3. **Opt-in**: Buyer opts into the ASA with their wallet
4. **Delivery**: Admin transfers ASA to buyer, DB updates owner
5. **Secondary Trade**: On MainNet, ASA is freely tradeable (no freeze/clawback)

### 5.2 Verification Flow

```
Client requests Commander data
    ↓
Server looks up commanderId in DB
    ↓
Server verifies ASA exists on-chain (indexer query)
    ↓
Server verifies ASA owner matches DB owner
    ↓
Server returns Commander data + ownership proof
```

### 5.3 Ownership Mismatch Handling

If DB owner ≠ ASA owner:
- Flag for admin review
- Allow player to claim ownership via wallet signature
- Do not allow gameplay actions until resolved

---

## 6. Transfer and Custody Rules

### 6.1 Transfer Types

| Transfer Type | Allowed? | Conditions |
|--------------|----------|------------|
| Admin → Buyer (initial delivery) | Yes | Buyer must opt-in first |
| Buyer → Buyer (secondary sale) | Yes (MainNet only) | No freeze/clawback on MainNet |
| Buyer → Admin (recovery) | Yes (TestNet only) | Admin can freeze/clawback on TestNet |
| Cross-network transfer | No | ASA is network-specific |

### 6.2 What Transfers with the NFT

| Item | Transfers? | Notes |
|------|------------|-------|
| Commander NFT (ASA) | Yes | On-chain ownership |
| Commander ID | Yes | Immutable, tied to ASA |
| Origin archetype | Yes | Immutable |
| Genesis DNA | Yes | Immutable (in metadata) |
| Current DNA traits | **No** | Off-chain, optional transfer |
| Experience / Level | **No** | Off-chain, optional transfer |
| Specializations | **No** | Off-chain, optional transfer |
| Battle history | **No** | Off-chain, optional transfer |
| Prestige count / Legacy traits | **No** | Off-chain, account-bound |
| Player name / PII | **No** | Never on-chain |

### 6.3 Off-Chain Transfer Option

When a Commander NFT is sold on secondary markets, the buyer may choose to:
- **Accept off-chain state**: DNA, XP, history transfer with the Commander
- **Start fresh**: Commander resets to base stats, new progression begins

This choice is made by the buyer at purchase time and recorded in the DB.

---

## 7. Private Information Exclusion

The following data is **NEVER** stored on-chain or in ASA metadata:

| Excluded Data | Reason |
|---------------|--------|
| Player real name | PII |
| Player email | PII |
| Player IP address | PII |
| Wallet transaction history | Privacy |
| Private messages | Privacy |
| Exact resource balances | Economic privacy |
| Precise territory locations | Strategic privacy |

Only the Algorand wallet address (public by nature of the blockchain) is associated with the Commander NFT.

---

## 8. Network Identity Consideration

**Observed discrepancy**: The Frontier server reports `"network": "Algorand TestNet"` in `/api/economics` even when running locally. This is because `APP_ENV` is unset → `appEnv()` returns null → network defaults to testnet.

**Impact on Commander ASA**:
- Commander ASAs minted in the local environment are actually on **TestNet**, not LocalNet
- TestNet freeze/clawback are enabled (for recovery during development)
- Commander metadata URL must point to the correct network's API
- Players should be informed which network their Commander NFT resides on

**Recommendation**: Display network badge in Commander UI showing "TestNet" or "MainNet" based on actual chain, not local server configuration.

---

## 9. Security Properties

| Property | Implementation |
|----------|---------------|
| Immutable origin | ASA metadata is set at creation, never modified |
| Verifiable progression | DB record + on-chain owner verification |
| No double-mint | Idempotency check before mint |
| Custody until delivery | Admin holds ASA until buyer opts in |
| No PII on-chain | Only wallet address + commander metadata |
| Transferable | MainNet: freely tradeable; TestNet: admin-controlled |
| History retention | Off-chain DB, optional transfer with NFT |

---

## 10. File Inventory

| File | Purpose |
|------|---------|
| `COMMANDER_ASA_ARCHITECTURE.md` | This document |
| `FRONTIER_COMMANDER_GENESIS.md` | Core design principles |
| `COMMANDER_DNA_MATRIX.csv` | DNA trait matrix |
| `COMMANDER_PROGRESSION.md` | XP, mastery, prestige |
| `COMMANDER_GAMEPLAY_INTEGRATION.md` | Gameplay effects |
| `COMMANDER_BALANCE_EXAMPLES.md` | Numerical examples |
| `COMMANDER_IMPLEMENTATION_ROADMAP.md` | Implementation plan |
