# FRONTIER Land & Subplot Economics Model

**Status:** Design specification (simulation prototype)  
**Scope:** Center-plus-eight subplot ownership system  
**Constraint:** Distinguishes gameplay ownership, blockchain asset ownership, and IP rights. All values experimental.

---

## 1. The Center-Plus-Eight Subplot System

Each land parcel consists of:

| Component | Count | Control |
|-----------|-------|---------|
| Center subplot | 1 | Primary owner; infrastructure hub |
| Surrounding subplots | 8 | Independently controlled; ring the center |
| Total subplots per parcel | 9 | Center + 8 surrounding |

---

## 2. Ownership Model

### Gameplay Ownership
- Who controls the subplot in the game client (build, mine, defend, terraform).
- Can differ from blockchain owner during contested transfers or pending claims.

### Blockchain Asset Ownership
- On-chain ASA/NFT owner of record for each subplot.
- Center subplot may be a distinct ASA from surrounding subplots, or all 9 under one asset.
- Opt-in required for wallet holders to receive subplot ASAs.

### Intellectual-Property Rights
- Game IP (art, lore, mechanics) owned by Frontier studio.
- Player ownership of a subplot is a license to use within the game, not IP transfer.
- No IP rights conveyed by subplot ownership.

---

## 3. Ownership Thresholds

| Threshold | Meaning |
|-----------|---------|
| Majority (5/9) | Control of center + 4 surrounding = parcel majority |
| Unanimous (9/9) | All subplots held by one owner = full parcel control |
| Center-only (1/9) | Center subplot owner can propose infrastructure changes |
| Quorum (ceil(9/2)) | Minimum for parcel-level governance votes |

---

## 4. Royalty Allocation Models

### Model A: Center-Weighted
- Center subplot owner: 60% of parcel royalties
- Each surrounding owner: 5% each (8 × 5% = 40%)
- Rationale: center provides infrastructure, surrounds contribute

### Model B: Equal Split
- All 9 owners: 11.11% each
- Rationale: simplest, treats all subplots equally

### Model C: Tiered by Development
- Base split: center 40%, surrounds 60% divided by development level
- More developed subplots earn higher royalty share
- Rationale: rewards active development

### Model D: Revenue-Share Pool
- Parcel revenue pooled, distributed pro-rata to staked ASCEND per subplot
- Rationale: aligns with economic contribution, not just ownership

---

## 5. Shared Infrastructure Benefits

| Benefit | Who Receives | Condition |
|---------|--------------|-----------|
| Center defense bonus | All 9 subplot owners | Center has defense improvements |
| Terraforming speed | Surrounding owners | Center terraform level ≥ threshold |
| Resource yield boost | All owners | Center has resource improvements |
| Marketplace access | All owners | Parcel has marketplace structure |

---

## 6. Territorial Development Incentives

| Action | Cost (ASCEND) | Benefit |
|--------|---------------|---------|
| Build center improvement | 100–1000 | Defense, production, storage |
| Subplot upgrade | 50–500 | Individual yield, defense |
| Parcel infrastructure | 500–5000 | Shared benefit for all 9 owners |
| Subplot transfer | Marketplace fee | Change owner of one subplot |

---

## 7. Model Comparison

| Model | Pros | Cons | Best For |
|-------|------|------|----------|
| Center-Weighted | Rewards center investment | Surround owners may feel under-rewarded | Infrastructure-focused parcels |
| Equal Split | Simple, fair | No incentive to develop center | Casual/low-activity parcels |
| Tiered | Rewards development | Complex to calculate | Active development clusters |
| Revenue-Share | Aligns with contribution | Requires ASCEND staking | Economically active parcels |

---

## 8. Rights Distinction Summary

| Right | Gameplay | Blockchain | IP |
|-------|----------|------------|-----|
| Build on subplot | Yes | ASA owner can transfer | No IP conveyed |
| Transfer subplot | In-game market | On-chain ASA transfer | Studio retains IP |
| Earn royalties | Distribution rules | On-chain royalty payment | Studio sets terms |
| Modify game art | No | No | Studio exclusive |
| Create derivative game | No | No | Studio exclusive |

---

## 9. Implementation Notes

- All ownership/royalty values are simulation parameters.
- No on-chain subplot ASA system exists yet (commander NFTs are the only NFTs on TestNet).
- Any on-chain subplot implementation requires MainNet gate + algo-auditor per AGENTS.md.
