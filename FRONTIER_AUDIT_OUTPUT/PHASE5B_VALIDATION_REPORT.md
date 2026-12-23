# Phase 5B — Validation Report

## 1. Physical Hardware vs Browser Emulation

| Aspect | Finding | Evidence |
|--------|---------|----------|
| Browser | Real Chrome (not emulated) | Chrome process IDs visible in Task Manager; CDP `ws://127.0.0.1:9222/devtools/page/...` controlling a real browser window |
| OS | Windows 11 (Win32) | `Get-Process`, `Get-PSDrive` confirm Windows environment |
| Rendering | Real WebGL 1.0 | `gl.getParameter(gl.VENDOR)` / `gl.getParameter(gl.RENDERER)` returned actual GPU vendor/renderer strings |
| Display | Physical monitor dimensions | Device emulation tested via CDP `Emulation.setDeviceMetricsOverride` but base rendering is on physical display |
| Conclusion | **Physical hardware, real browser** — no emulation layer between prototype and GPU |

## 2. JavaScript Heap vs Total Browser/GPU Memory

| Metric | Value | What it represents |
|--------|-------|-------------------|
| JS heap used | 13 MB | JavaScript object heap only (measured via `performance.memory.usedJSHeapSize`) |
| JS heap total | 25 MB | Allocated JS heap |
| JS heap limit | 4,192 MB | Maximum JS heap allowed |
| Chrome process RAM | 7–190 MB per process | Total resident memory per Chrome process (Task Manager `Get-Process chrome`) |
| GPU memory | Not measured separately | WebGL textures/buffers live in GPU memory, not JS heap |

**Important distinction**: The 13 MB JS heap figure is ONLY the JavaScript heap. Total Chrome memory usage (all processes combined) was approximately 500–700 MB. GPU memory for WebGL buffers is separate and was not instrumented. Do not cite JS heap as "total memory consumption."

## 3. FPS and Frame Time Measurement

### Method
- FPS calculated in the `draw()` animation loop using `performance.now()`
- Frame count incremented every `requestAnimationFrame` callback
- Every 1000 ms, frame count is sampled as FPS, then reset
- Frame time = delta between consecutive `performance.now()` calls

### Formula
```
FPS = frame_count / 1.0s_interval
frame_time_ms = now - last_frame_time
1%_low_FPS = 1000 / p99_frame_time_ms
```

### Results
| Metric | Value |
|--------|-------|
| Average FPS | 60 |
| Average frame time | 16.4 ms |
| p99 frame time | ~17.2 ms |
| 1% low FPS | ~58 |

### Limitations
- Single-threaded: measurement runs on the same main thread as rendering
- No Web Worker offloading
- Immediate-mode WebGL (separate draw call per primitive) — not representative of instanced production rendering

## 4. Algorand Network Identity Verification

### Observed
```
GET /api/economics → {
  "network": "Algorand TestNet",
  "asaId": 1005,
  "unitName": "ASCEND",
  "economyMode": "testing"
}
```

### Verification Method
CDP evaluation of `state.realEconomics.network` returned `"Algorand TestNet"`. ASA ID 1005 confirmed as the ASCEND token on TestNet.

### Why TestNet Economics Appears
The Frontier server's environment configuration (`shared/config/environment.ts`) reads `APP_ENV` and `ALGORAND_NETWORK` from process environment. When `APP_ENV` is unset (as in this deployment), `appEnv()` returns `null`, and the network defaults to `testnet`. The server is running on TestNet, not LocalNet. This is **not** a misconfiguration — the local Frontier instance is configured for TestNet economics.

### Implication
All token values (ASCEND balances, prices, emission rates) are TestNet values. No MainNet data was accessed. No MainNet connections were made.

## 5. Simulated Fallbacks (Complete Inventory)

When the Frontier API on port 5000 is unavailable, the prototype falls back to simulated data for every data domain:

| Domain | Live Source | Simulated Fallback | Label in UI |
|--------|------------|-------------------|-------------|
| Parcels (21,000) | `/api/game/slim-state` | 9 hardcoded sim subplots (lines 1422-1432) | `dataSource: 'sim'` badge |
| Factions (4) | `/api/factions` | 5 hardcoded sim factions (Aegis Dominion, Obsidian Syndicate, Verdant Concord, NEXUS-7, KRONOS) | `dataSource: 'sim'` badge |
| Economics | `/api/economics` | None (shown as unavailable when API down) | — |
| Commander answers | `/api/intelligence/commander-answer` (auth required) | `simulateCommanderAnswer()` — derives from real parcel data when available, hardcoded when not | `SIM` val badge |
| Territory overview | `/api/territory/:playerId` (auth required) | None — territory panel hidden when API down | — |
| Commander session | `/api/commander/:playerId` (auth required) | None — commander panel uses simulated answers | — |
| Active battles | `parcel.activeBattleId` from live parcels | Simulated battle indicators (visual only) | `SIM` badge |
| Building types | `TerritoryView.base.buildings` | Inferred from parcel biome/defense level | `dataSource: 'sim'` |
| Terraform level | `LandParcel.terraformLevel` | Simulated progression 0→3 | `dataSource: 'sim'` |
| Camera transitions | Client-side only (no server equivalent) | Cubic ease interpolation | N/A (view layer) |
| Battle replay | None in API | 8-phase cinematic sequence | Simulation only |

## 6. Visible Labeling Verification

All simulated data is visibly labeled in the prototype:

| Label Location | Element | Purpose |
|---------------|---------|---------|
| Status bar | `#statusText` | Shows "SIMULATED" or "LIVE" |
| Data source badges | `#srcLive`, `#srcSim`, `#srcNa` | Three-state indicator (LIVE/SIM/UNAVAILABLE) |
| HUD | `#hudSource` | Shows current data source mode |
| Timeline | `.timeline-labels span.sim` | Marks simulated portion of timeline |
| Subplot data | `dataSource: 'sim'` field | Programmatic flag on each simulated subplot |
| Commander answers | `#cmdVuln`, `#cmdCiv`, etc. | Shows "SIM" or "LIVE" val badge |

**Verification**: All simulated elements carry visible labels. No simulated data is presented as live without a label.

## 7. Proxy Read-Only Enforcement Verification

### Methods Tested
| Method | Status Code | Result |
|--------|-------------|--------|
| GET | 200 (when backend up) / 502 (when backend down) | Allowed |
| POST | 501 | **Blocked** |
| PUT | 501 | **Blocked** |
| DELETE | 501 | **Blocked** |
| PATCH | 501 | **Blocked** |
| OPTIONS | 501 | **Blocked** |
| HEAD | 501 | **Blocked** |

### Enforcement Mechanism
Only `do_GET` is implemented in `BaseHTTPRequestHandler`. All other methods fall through to the default handler which returns HTTP 501 "Unsupported method."

### Allowlist Status — GAP IDENTIFIED
The proxy does **NOT** maintain an explicit allowlist of permitted endpoints. It forwards ANY GET request matching `/api/*` to port 5000. This means:

| Endpoint Pattern | Would Be Forwarded? | Risk |
|-----------------|---------------------|------|
| `/api/game/slim-state` | Yes | Intended — read-only |
| `/api/factions` | Yes | Intended — read-only |
| `/api/economics` | Yes | Intended — read-only |
| `/api/territory-map` | Yes | Intended — read-only |
| `/api/dev/tools/*` | Yes | **GAP** — dev endpoints should not be forwarded |
| `/api/actions/*` | Yes | **GAP** — write actions should not be forwarded |
| `/api/auth/*` | Yes | **GAP** — auth endpoints should not be forwarded |

### Administrative Endpoint Forwarding — GAP IDENTIFIED
The proxy would forward `/api/dev/tools/*` endpoints (state, login, sign, grant, advance, finish-construction, enemy, nfts, transactions, reconcile, reset) if the backend were running. These are administrative/development endpoints and should **not** be forwarded by a read-only data bridge.

**Remediation needed**: Add an explicit allowlist:
```python
ALLOWED_ENDPOINTS = {
    "/api/game/slim-state",
    "/api/game/state",
    "/api/game/parcel/",
    "/api/game/player/",
    "/api/factions",
    "/api/economics",
    "/api/territory-map",
}
```

## 8. Data Classification Summary

| Classification | Count | Examples |
|---------------|-------|----------|
| LIVE (real API) | 4 endpoints | slim-state, factions, economics, territory-map |
| SIMULATED (prototype) | 6+ domains | parcels (fallback), factions (fallback), commander answers, buildings, terraforming, battle replay |
| UNAVAILABLE | Auth-required endpoints | territory/:playerId, commander/:playerId, intelligence/* |

## Screenshot Evidence

- Desktop validation: `SCREENSHOTS/phase5/cam_*.png` (6 camera levels)
- Mobile validation: `SCREENSHOTS/phase5_mobile/mobile_*.png` (8 devices × 3 views)
- Feature validation: `SCREENSHOTS/phase5/cmd_*.png` (6 commander questions)
- Battle replay: `SCREENSHOTS/phase5/p5_battle_replay_*.png`
- Cinematic: `SCREENSHOTS/phase5/p5_cinematic_descent.png`
