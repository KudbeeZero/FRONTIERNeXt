# FRONTIER Network Identity Report

**Status:** Read-only investigation  
**Scope:** ASA ID references, network configuration, APP_ENV defaults  
**Constraint:** No network configuration modified. No real transactions.

---

## 1. ASA IDs Found in Codebase

| ASA ID | Source File | Context | Network |
|--------|-------------|---------|---------|
| 755818217 | `server/services/chain/asa.spec.ts:38` | Test example value for `ASCEND_ASA_ID` env var | TestNet |
| 755818217 | `.kilo/mcp/server.js:529` | `chain.localnetStatus` returns `asaId: 755818217` | TestNet (simulated) |
| 764083761 | `server/routes/ascendMetadata.ts:25` | Hardcoded `export const ASCEND_ASA_ID = 764083761;` | TestNet |
| 1005 | **Not found anywhere** | Referenced in Phase 8 task as a discrepancy candidate | — |

**ASA 1005 does not exist in this codebase.** No file references it. It is a stale or external reference with no corresponding code.

---

## 2. Network Configuration

### APP_ENV

| Value | Meaning | Default |
|-------|---------|---------|
| unset/null | MainNet rules apply (fail-closed for dev tools) | **unset** in today's deployments |
| `local` | Local development stack | Not set by default |
| `testnet` | TestNet deployment | Not set by default |
| `mainnet` | MainNet deployment | Not set by default |

Source: `artifacts/frontier-al/server/config/environment.ts:12-15`

**APP_ENV is optional.** Where unset (today's deployments), only MainNet rules apply — existing hosts keep booting. Dev tools (`devToolsEnabled`) require `APP_ENV=local` AND `ALGORAND_NETWORK=localnet` AND loopback URLs.

### ALGORAND_NETWORK

| Value | Default | Source |
|-------|---------|--------|
| `testnet` | Yes (when unset) | `client.ts:200`, `index.ts:211` |
| `localnet` | No | Must be set explicitly |
| `mainnet` | No | Must be set explicitly; requires `ALGOD_URL`, `INDEXER_URL`, pinned `ASCEND_ASA_ID` |

Default ALGOD_URL: `https://testnet-api.algonode.cloud`  
Default INDEXER_URL: `https://testnet-idx.algonode.cloud`  
Source: `client.ts:160-161`

### Genesis Identity

- `genesisID`: `"testnet-v1.0"` found in `auth.spec.ts:18`
- `genesisHash`: `new Uint8Array(32).fill(7)` found in `auth.spec.ts:19`
- `publicChainError()` rejects LocalNet config that reaches a public chain genesis (`mainnet-`, `testnet-`, `betanet-` prefix)  
  Source: `environment.ts:30-34`

---

## 3. MCP Server Reported Network Identity

`chain.localnetStatus` (`.kilo/mcp/server.js:525-540`):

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
  "simulator": true,
  "note": "Commander ASAs minted locally are on TestNet, not LocalNet. APP_ENV unset defaults to testnet."
}
```

**This is simulated data**, not a live node query. The MCP server does not connect to algod/indexer.

---

## 4. Discrepancies

| Issue | Detail | Risk |
|-------|--------|------|
| ASA ID not single-sourced | `ascendMetadata.ts` hardcodes 764083761; `asa.spec.ts`/MCP use 755818217 | Two different ASCEND ASA IDs in circulation |
| ASA 1005 referenced but absent | Task mentions ASA 1005; no code reference exists | Stale/external reference, no grounding |
| MCP reports 755818217 | MCP `chain.localnetStatus` uses 755818217, but `ascendMetadata.ts` uses 764083761 | Conflicting on-chain identity |
| APP_ENV unset → MainNet rules | Default behavior is MainNet fail-closed, but ALGORAND_NETWORK defaults to testnet | Potential config mismatch at boot |
| MCP network claim vs reality | MCP says "testnet" / "simulated", no live node check | Not authoritative for production |

---

## 5. Recommended Fail-Closed Behavior

1. **Single source of truth:** Resolve ASCEND ASA ID from `ASCEND_ASA_ID` env var only (already the pattern in `asa.ts:getPinnedAscendAsaId()`). Remove hardcoded 764083761 from `ascendMetadata.ts` or derive it from the same pinned value.
2. **Reject unknown ASA 1005:** Do not treat "1005" as a valid ASCEND ASA ID. It has no codebase grounding.
3. **Network mismatch fail-closed:** If `APP_ENV` and `ALGORAND_NETWORK` disagree (e.g. `APP_ENV=testnet` but `ALGORAND_NETWORK=localnet`), `environmentErrors()` already reports this. Enforce at boot.
4. **MCP network indicator:** Label as "simulated — not verified against live node". Never use MCP `chain.localnetStatus` output to authorize on-chain actions.
5. **MainNet requires explicit pin:** Already enforced (`environment.ts:68`). Keep. No `ASCEND_ASA_ID` auto-creation off LocalNet.

---

## 6. Verification Method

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
