# FRONTIER Commander Delegation

**Status:** Design + simulated prototype  
**Location:** `FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/docs/FRONTIER_COMMANDER_DELEGATION.md`  
**Engine:** `engine/policy-engine.js` — `DelegationStore` class  
**Tests:** `tests/acceptance-tests.js` — delegation authorization, budgets, thresholds, revocation, emergency stop

---

## 1. Purpose

Design future player-controlled Commander allowances. A Commander (NFT identity, zero on-chain stats) may be delegated limited authority to act on a player's behalf, scoped by action, recipient, budget, time, and confirmation threshold.

**Key rule:** AI agents must never receive raw wallet credentials. Delegation is the controlled alternative.

## 2. Delegation Record

| Field | Meaning |
|-------|---------|
| `id` | Delegation id |
| `playerId` | Owning player |
| `commanderId` | Commander NFT identity |
| `approvedActions` | Set of allowed action categories (e.g. transfer, mint) |
| `dailyBudgetMicro` | Daily cumulative spend cap (micro-ASCEND) |
| `dailySpentMicro` | Spent today (resets daily) |
| `approvedRecipients` | Set of allowed recipient ids (empty = any) |
| `humanConfirmationThresholdMicro` | Amount at/above which human confirmation is required |
| `expiresAt` | Delegation expiry |
| `active` / `revoked` / `emergencyStop` | Lifecycle state |
| `history[]` | Operation history (ts, action, recipient, amount, status) |

## 3. Authorization Checks

`authorize(playerId, delegationId, action, recipient, amountMicro, requiresHumanConfirm)` enforces, in order:

1. Delegation exists, is `active`, not `revoked`, not `emergencyStop`, not expired.
2. `playerId` owns the delegation.
3. `action` is in `approvedActions`.
4. `recipient` is in `approvedRecipients` (if non-empty).
5. `amountMicro` ≥ 0.
6. Daily cumulative budget: `dailyBudgetMicro − dailySpentMicro ≥ amountMicro`.
7. Human confirmation: if `amountMicro ≥ humanConfirmationThresholdMicro` and `requiresHumanConfirm === false`, reject.

On success: `dailySpentMicro += amountMicro`, append to history.

## 4. Lifecycle Controls

| Control | Effect |
|---------|--------|
| `revoke(playerId, delegationId)` | Sets `revoked = true`, `active = false` |
| `emergencyStop(playerId, delegationId)` | Sets `emergencyStop = true`, `active = false` (immediate) |
| Expiry | `expiresAt` blocks new authorizations once passed |

## 5. Example

Player alice delegates Commander `cmd:sentinel-1`:
- Approved actions: `transfer`
- Daily budget: 1,000 ASCEND (1,000,000,000 micro)
- Approved recipient: `player:bob`
- Human confirmation threshold: 500 ASCEND

Alice authorizes a 300 ASCEND transfer to bob → OK (below threshold, within budget).
Alice authorizes a 500 ASCEND transfer without `requiresHumanConfirm` → rejected (`human_confirmation_required`).

## 6. Simulated vs Real

This is a **design prototype**. The running application mints Commander ASAs (ARC-3, admin custody) but has **no delegation allowance system**. No wallet credentials are ever exposed to agents.
