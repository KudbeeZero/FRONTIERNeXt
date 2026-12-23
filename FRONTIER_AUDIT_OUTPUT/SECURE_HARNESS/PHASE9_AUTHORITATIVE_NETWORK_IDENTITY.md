# FRONTIER Phase 9 — Authoritative Network Identity Model

**Status:** Read-only investigation  
**Scope:** ASCEND ASA ID authority, network identity model, configuration resolution  
**Constraint:** No application source modifications. No real transactions. No network configuration changes.

---

## 1. Problem Statement

Three ASA ID values circulate in the codebase with no single source of truth:

| ASA ID | Source | Context | Grounding |
|--------|--------|---------|-----------|
| 764083761 | `server/routes/ascendMetadata.ts:25` | Hardcoded `export const ASCEND_ASA_ID = 764083761;` | TestNet (hardcoded) |
| 755818217 | `server/services/chain/asa.spec.ts:38` | Test example value for `ASCEND_ASA_ID` env var | TestNet (spec example) |
| 755818217 | `.kilo/mcp/server.js:529` | `chain.localnetStatus` returns `asaId: 755818217` | Simulated (MCP) |
| 1005 | Referenced in tasking only | No codebase reference exists | Stale / external |

**ASA 1005 does not exist anywhere in the codebase.** It is an ungrounded reference.

## 2. Authoritative Resolution

### Recommended single source of truth

**The `ASCEND_ASA_ID` environment variable is the only authoritative source.**

This is already the pattern implemented in `server/services/chain/asa.ts:getPinnedAscendAsaId()`. The env var must be:
- Pinned (not auto-discovered)
- Explicitly configured for MainNet (`environment.ts:68` already enforces this)
- Refused for auto-creation off LocalNet

### What to remove / change (recommendations only — no source modifications made)

| File | Issue | Recommendation |
|------|-------|----------------|
| `server/routes/ascendMetadata.ts:25` | Hardcoded `ASCEND_ASA_ID = 764083761` | Remove hardcoded value; import from pinned config or read `ASCEND_ASA_ID` env var |
| `server/services/chain/asa.spec.ts:38` | Test example uses 755818217 | Keep as spec example only; document that it is not authoritative |
| `.kilo/mcp/server.js:529` | MCP reports 755818217 as `asaId` | Label as "simulated — not verified"; never use MCP output to authorize on-chain actions |

### ASA 1005 — runtime observation, not chain verification

ASA 1005 was observed as `ascendAsaId` in a live MCP `chain.localnetStatus` response (network: localnet, ready: true). This is a **runtime observation**, not chain verification against algod/indexer. The MCP server does not connect to a live node — the value is simulated.

**Do not reject ASA 1005 outright** based on absence from codebase. Instead:
- Treat any ASA ID observed only in MCP/runtime responses as **unverified**
- **Never** dynamically authorize transactions using an unverified asset identity
- The authoritative ASA ID must come from the pinned `ASCEND_ASA_ID` env var, confirmed against chain state before any on-chain action


## 3. Network Identity Model

### Configuration layers (authoritative order)

| Layer | Source | Authority |
|-------|--------|-----------|
| 1 | `ASCEND_ASA_ID` env var | **Highest** — pinned ASA identity |
| 2 | `ALGORAND_NETWORK` env var | Network target (localnet/testnet/mainnet) |
| 3 | `APP_ENV` env var | Deployment context (local/testnet/mainnet) |
| 4 | `ALGOD_URL` / `INDEXER_URL` | Required for MainNet |
| 5 | Defaults | `ALGORAND_NETWORK=testnet`, `APP_ENV=unset` (MainNet rules) |

### Fail-closed rules

1. **MainNet requires explicit `ALGOD_URL`, `INDEXER_URL`, and pinned `ASCEND_ASA_ID`.** Already enforced. Keep.
2. **No `ASCEND_ASA_ID` auto-creation off LocalNet.** Already enforced. Keep.
3. **`APP_ENV` and `ALGORAND_NETWORK` mismatch is reported by `environmentErrors()`.** Enforce at boot — fail-closed on mismatch.
4. **Reject unknown network names.** Already enforced. Keep.
5. **ASA ID observed only in MCP/runtime responses is unverified.** Never authorize on-chain transactions using an MCP-reported ASA ID without confirming it against chain state (algod/indexer).

## 4. MCP Network Identity

`chain.localnetStatus` (`.kilo/mcp/server.js:525-540`) returns simulated data:

```json
{
  "network": "testnet",
  "nodeStatus": "simulated",
  "asaId": 755818217,
  "unitName": "ASCEND",
  "economyMode": "testing",
  "freezeEnabled": true,
  "clawbackEnabled": true,
  "autoCreationRefused": true,
  "mainnetRequiresExplicitConfig": true,
  "localnetNodeRunning": false,
  "simulator": true
}
```

**Live MCP runtime observation** (independent query, 2026-12-22):

```
network: localnet
ready: true
ascendAsaId: 1005
atomicPurchase: true
```

**Both are non-authoritative.** The MCP server does not connect to algod/indexer. MCP-reported values — whether simulated defaults or live runtime observations — are **not chain-verified**. Never use any MCP-reported ASA ID (755818217 or 1005) to authorize on-chain actions without confirming against chain state. All MCP network indicators must be labeled "simulated — not verified against live node".

## 5. Verification Method

All findings from read-only inspection of:
- `server/config/environment.ts`
- `server/config/startup.ts`
- `server/routes/ascendMetadata.ts`
- `server/services/chain/asa.ts`
- `server/services/chain/client.ts`
- `server/services/chain/asa.spec.ts`
- `server/index.ts`
- `.kilo/mcp/server.js`

No network calls made. No configuration modified.

## 6. Open Items (Owner Decision)

1. **Select the authoritative ASA ID:** 764083761 (hardcoded in ascendMetadata.ts) or 755818217 (used in tests/MCP). Pin it via `ASCEND_ASA_ID` env var.
2. **Remove hardcoded 764083761** from `ascendMetadata.ts` or derive from env var.
3. **Document ASA 1005 rejection** in code paths that validate ASA IDs.
4. **Add `ASCEND_ASA_ID` to deploy checklist** alongside migrations `0017` then `0018`.
