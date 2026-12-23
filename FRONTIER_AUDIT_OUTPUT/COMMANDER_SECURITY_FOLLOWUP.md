# FRONTIER — Commander Genesis Security Follow-Up

**Design Document** | Phase 6A | Architecture Only | No Code Changes

---

## 1. Proxy Allowlist Correction

### 1.1 Current State (Phase 5 Proxy)

The Python proxy server on port 5050 (`C:\Users\domin\AppData\Local\Temp\kilo\proxy_server.py`) forwards **any** GET request matching `/api/*` to the Frontier game server on port 5000. Only `do_GET` is implemented; all other HTTP methods return 501.

**Endpoints currently forwarded (all GET)**:
| Endpoint | Category | Should Forward? |
|----------|----------|-----------------|
| `/api/game/slim-state` | Read-only game state | ✅ Yes |
| `/api/game/state` | Read-only game state | ✅ Yes |
| `/api/game/parcel/:id` | Read-only parcel | ✅ Yes |
| `/api/game/player/:id` | Read-only player | ✅ Yes |
| `/api/factions` | Read-only factions | ✅ Yes |
| `/api/economics` | Read-only economics | ✅ Yes |
| `/api/territory-map` | Read-only map | ✅ Yes |
| `/api/intelligence/commander-answer` | Read-only (auth required) | ✅ Yes |
| `/api/intelligence/commander-briefing` | Read-only (auth required) | ✅ Yes |
| `/api/dev/tools/*` | Administrative | ❌ **NO** — should be blocked |
| `/api/actions/*` | Write operations | ❌ **NO** — should be blocked |
| `/api/auth/*` | Authentication | ❌ **NO** — should be blocked |
| `/api/nft/*` | NFT operations | ❌ **NO** — should be blocked |
| `/api/waitlist/*` | Waitlist operations | ❌ **NO** — should be blocked |
| `/api/blockchain/*` | Blockchain status | ❌ **NO** — should be blocked |
| `/faction/*` | Faction pages | ❌ **NO** — should be blocked |
| `/nft/*` | NFT metadata/images | ❌ **NO** — should be blocked |

### 1.2 Required Fix

Replace wildcard `/api/*` forwarding with an explicit **allowlist**:

```python
ALLOWED_ENDPOINTS = {
    "/api/game/slim-state",
    "/api/game/state",
    "/api/game/parcel/",
    "/api/game/player/",
    "/api/factions",
    "/api/economics",
    "/api/territory-map",
    "/api/intelligence/commander-answer",
    "/api/intelligence/commander-briefing",
}
```

**Matching logic**:
- Exact match for `/api/game/slim-state`, `/api/game/state`, `/api/factions`, `/api/economics`, `/api/territory-map`
- Prefix match for `/api/game/parcel/`, `/api/game/player/` (any parcel/player ID)
- Query parameter match for `/api/intelligence/commander-answer?question=...`, `/api/intelligence/commander-briefing?sinceHours=...`

**All other paths**: Return HTTP 403 "Endpoint not allowed" — do not forward to port 5000.

### 1.3 Endpoints Explicitly Blocked

| Endpoint Pattern | Reason |
|-----------------|--------|
| `/api/dev/tools/*` | Administrative endpoints (login, sign, grant, advance, finish-construction, enemy, reconcile, reset) — must never be exposed through proxy |
| `/api/actions/*` | Write operations (mine, build, attack, collect, purchase) — proxy is read-only |
| `/api/auth/*` | Authentication (nonce, verify, logout, quick-auth) — must not be proxied |
| `/api/nft/*` | NFT mint/deliver/retry — write operations on blockchain |
| `/api/waitlist/*` | Waitlist join — write operation |
| `/api/blockchain/*` | Blockchain status — should be queried directly, not proxied |
| `/api/economics/history` | Economics history — not in allowlist (read-only but not needed) |
| `/faction/*` | Faction HTML pages — not API data |
| `/nft/metadata/*` | NFT metadata — should be served directly, not proxied |

---

## 2. LocalNet / TestNet Identity Discrepancy

### 2.1 Observed Behavior

The Frontier server on port 5000 reports `"network": "Algorand TestNet"` in the `/api/economics` response, even when running in a local development environment.

**Actual response** (from live server):
```json
{
  "network": "Algorand TestNet",
  "asaId": 1005,
  "unitName": "ASCEND",
  "economyMode": "testing"
}
```

### 2.2 Root Cause

In `shared/config/environment.ts`, the `appEnv()` function reads `APP_ENV` from environment variables:

```typescript
export function appEnv(env: Env = process.env): AppEnv | null {
  const v = env.APP_ENV;
  return v === "local" || v === "testnet" || v === "mainnet" ? v : null;
}
```

When `APP_ENV` is **unset** (as in the current deployment), `appEnv()` returns `null`. The network then defaults to `"testnet"` in `environmentErrors()`:

```typescript
const network = env.ALGORAND_NETWORK ?? "testnet";
```

So even though the server is running locally, it reports itself as TestNet because:
1. `APP_ENV` is not set to `"local"`
2. `ALGORAND_NETWORK` defaults to `"testnet"`
3. The economics endpoint reports `"network": "Algorand TestNet"`

### 2.3 Impact on Commander Genesis

| Aspect | Impact |
|--------|--------|
| Commander ASA network | ASAs minted in this environment are actually on **TestNet**, not LocalNet |
| Freeze/clawback | TestNet keeps freeze/clawback roles (for recovery); MainNet disables them |
| Metadata URL | Must point to TestNet API, not MainNet |
| Player communication | Players should see "TestNet" badge, not "LocalNet" |
| Commander transfers | TestNet: admin-controlled; MainNet: freely tradeable |

### 2.4 Recommended Fix

**Option A: Set APP_ENV explicitly**
```
APP_ENV=local
ALGORAND_NETWORK=localnet
```
This would make the server report `"network": "LocalNet"` but requires a LocalNet Algorand node running.

**Option B: Accept TestNet (recommended for now)**
Keep the server on TestNet. Add a network identity badge in the Commander UI showing the actual network from `/api/economics`, not from server configuration.

**Option C: Display actual network**
In the Commander UI, fetch `/api/economics` and display the `network` field directly. Don't infer network from server environment.

**Recommendation**: Option B + C — run on TestNet (no LocalNet node needed), display actual network from API response in the UI.

---

## 3. Additional Security Considerations for Commander Genesis

### 3.1 Commander NFT Security

| Property | Requirement | Status |
|----------|-------------|--------|
| Immutable origin | ASA metadata set at creation, never modified | Design supports this |
| No PII on-chain | Only wallet address + commander metadata | Design enforces this |
| Ownership verification | DB owner == ASA owner | Must be implemented in routes |
| Transfer custody | Admin holds until buyer opts-in | Existing pattern, preserved |
| Secondary trade | MainNet: tradeable; TestNet: admin-controlled | Existing pattern, preserved |

### 3.2 DNA and Progression Security

| Property | Requirement | Status |
|----------|-------------|--------|
| DNA bounds (10–90) | Enforced at all times, client and server | Must be implemented |
| XP earned only, never purchased | No ASCEND → XP conversion | Design enforces this |
| One active Commander | Only one Commander gains experience at a time | Design enforces this |
| Prestige limit (max 5) | Hard cap on prestiges | Design enforces this |

### 3.3 Proxy Security Checklist

- [ ] Only GET method allowed (POST/PUT/DELETE/HEAD/OPTIONS return 501)
- [ ] Explicit endpoint allowlist (no wildcard forwarding)
- [ ] No `/api/dev/tools/*` endpoints forwarded
- [ ] No `/api/actions/*` endpoints forwarded
- [ ] No `/api/auth/*` endpoints forwarded
- [ ] No `/api/nft/*` endpoints forwarded
- [ ] All blocked endpoints return 403, not forwarded to port 5000
- [ ] Cache-Control: no-cache on all proxied responses
- [ ] No credentials or secrets logged by proxy

---

## 4. File Inventory

| File | Purpose |
|------|---------|
| Security follow-up (this document) | Proxy allowlist + TestNet identity |
| `FRONTIER_COMMANDER_GENESIS.md` | Core design principles |
| `COMMANDER_DNA_MATRIX.csv` | DNA trait matrix |
| `COMMANDER_PROGRESSION.md` | XP, mastery, prestige |
| `COMMANDER_ASA_ARCHITECTURE.md` | Algorand ASA integration |
| `COMMANDER_GAMEPLAY_INTEGRATION.md` | Gameplay effects |
| `COMMANDER_BALANCE_EXAMPLES.md` | Numerical examples |
| `COMMANDER_IMPLEMENTATION_ROADMAP.md` | Implementation plan |
