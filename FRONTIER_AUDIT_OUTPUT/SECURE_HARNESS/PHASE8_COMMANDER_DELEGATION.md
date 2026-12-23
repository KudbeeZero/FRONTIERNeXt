# FRONTIER Commander Autonomy Lab

**Status:** Design + simulation demonstration  
**Scope:** Persistent Commander operating under restricted delegated authority  
**Constraint:** Commander NFTs have zero on-chain stats; AI agents never receive wallet credentials.

---

## 1. Example Delegation Policy

| Rule | Value |
|------|-------|
| Daily allowance | 100 ASCEND (100,000,000 micro-ASCEND) |
| Max per operation | 20 ASCEND (20,000,000 micro-ASCEND) |
| Approved actions | `upgrade_defensive`, `purchase_resources` |
| Prohibited actions | `transfer_land`, `transfer_external_wallet` |
| Approved recipients | Internal game contracts only |
| Human confirmation threshold | 50 ASCEND (at/above requires owner confirm) |
| Owner revocation | Immediate, effective on next operation |

---

## 2. Demonstration Scenarios

### Scenario 1: Approved operation (within limits)

```
Commander: cmd:sentinel-1
Action: upgrade_defensive
Recipient: plot:alpha-7
Amount: 15 ASCEND
Human confirm: false
Result: APPROVED
Daily spent: 15 ASCEND (15% of daily budget)
Remaining: 85 ASCEND
```

### Scenario 2: Approved operation with human confirmation

```
Commander: cmd:sentinel-1
Action: purchase_resources
Recipient: market:ore-depot
Amount: 60 ASCEND
Human confirm: true
Result: APPROVED (at/above 50 ASCEND threshold, owner confirmed)
Daily spent: 75 ASCEND
Remaining: 25 ASCEND
```

### Scenario 3: Rejected — exceeds max per operation

```
Commander: cmd:sentinel-1
Action: upgrade_defensive
Recipient: plot:alpha-7
Amount: 25 ASCEND
Human confirm: false
Result: REJECTED — exceeds 20 ASCEND per-operation cap
```

### Scenario 4: Rejected — prohibited action (land transfer)

```
Commander: cmd:sentinel-1
Action: transfer_land
Recipient: player:bob
Amount: 0 ASCEND
Human confirm: true
Result: REJECTED — action_not_approved (land_transfer not in approvedActions)
```

### Scenario 5: Rejected — external wallet transfer

```
Commander: cmd:sentinel-1
Action: transfer_external_wallet
Recipient: 0xexternal
Amount: 10 ASCEND
Human confirm: false
Result: REJECTED — action_not_approved
```

### Scenario 6: Rejected — daily budget exhausted

```
Daily spent: 100 ASCEND (budget fully used)
Action: purchase_resources
Amount: 1 ASCEND
Result: REJECTED — daily_budget_exceeded
```

### Scenario 7: Owner revocation (immediate)

```
Owner revokes delegation cmd:sentinel-1
Subsequent action: purchase_resources, 5 ASCEND
Result: REJECTED — delegation_not_active (revoked)
```

### Scenario 8: Expired delegation

```
Delegation expiresAt: 2026-12-22T05:00:00Z
Current time: 2026-12-22T06:00:00Z
Action: upgrade_defensive, 5 ASCEND
Result: REJECTED — delegation_expired
```

---

## 3. Commander Traits vs Security Policy

| Trait | Influence | Cannot Override |
|-------|-----------|-----------------|
| INT (Intelligence) | Recommends efficient resource purchases | Cannot approve unapproved actions |
| LDR (Leadership) | Recommends defensive upgrade priorities | Cannot raise daily budget |
| AGG (Aggression) | Recommends offensive actions | Cannot authorize `transfer_land` (not approved) |
| LOY (Loyalty) | Affects recommendation confidence | Cannot bypass revocation |
| ADP (Adaptability) | Adjusts to changing resource prices | Cannot bypass human confirmation threshold |

**Rule:** DNA modifiers influence *recommendations* only. Security policy (approved actions, budget, threshold, revocation) is enforced independently and cannot be overridden by Commander traits.

---

## 4. Implementation

This is demonstrated in the Phase 7 `DelegationStore` prototype (`engine/policy-engine.js:496-571`) and covered by acceptance tests:
- `commander delegation authorizes within daily budget`
- `commander delegation rejects unapproved action`
- `commander delegation rejects unapproved recipient`
- `commander delegation enforces daily cumulative budget`
- `commander delegation human confirmation threshold`
- `commander delegation revocation and emergency stop`

The Commander NFT binding (linking `delegationId` to an actual on-chain Commander ASA) requires application integration and is not part of this prototype.
