---
name: browser-testing
description: "FRONTIER browser testing: headless visual testing recipe (docs/HEADLESS_VISUAL_TESTING.md), throwaway local Postgres + drizzle-kit push + server + vite + headless Chromium + SwiftShader software WebGL, dev quick-auth, programmatic faction-gate clear, ~30s settle waits, CDP validation on port 9222, mobile responsive testing (8 device configs 360×800 to 2560×1440), FPS/memory monitoring, screenshot capture. Use for UI verification, visual regression, and headless browser testing questions."
---

# Browser Testing Skill

## Headless Visual Testing Recipe

**Strict recipe** (`docs/HEADLESS_VISUAL_TESTING.md`):

1. Throwaway local Postgres (as `nobody`, initdb refuses root)
2. `drizzle-kit push` to apply schema
3. Server with `DEV_LOGIN_ENABLED=true PUBLIC_BASE_URL=http://localhost:5000`
4. Vite with `VITE_DEV_MODE=true`
5. `pnpm run smoke:visual` — headless Chromium + SwiftShader software WebGL
6. Dev quick-auth, programmatic faction-gate clear (DOM `el.click()` via `page.evaluate`)
7. Generous ~30s settle waits

### Key Traps

- Never screenshot production through sandbox proxy (browser TLS reset even though curl works — run locally instead)
- `localhost` curls need `--noproxy '*'`
- Playwright trusted clicks intercepted on faction gate — use DOM `el.click()` via `page.evaluate`

## CDP Validation

- Chrome `--remote-debugging-port=9222`
- `websocket-client` installed
- CDP scripts: `C:\Users\domin\AppData\Local\Temp\kilo\cdp_validate.py`, `cdp_verify.py`
- Validate HTTP 200, FPS, memory, WebGL, mobile responsiveness

## Performance Targets (Verified)

| Metric | Target | Achieved |
|--------|--------|----------|
| FPS | 60 | 60-61 |
| Frame time | ~16.7ms | 16.4-16.7ms |
| JS Heap memory | — | 12-13 MB |
| WebGL errors | 0 | 0 |
| Mobile devices | 8 configs | All 60 FPS |

## Device Test Matrix

| Device | Width | Height | Status |
|--------|-------|--------|--------|
| Desktop | 2560 | 1440 | ✅ |
| Laptop | 1920 | 1080 | ✅ |
| iPhone 12 | 390 | 844 | ✅ |
| iPhone SE | 375 | 667 | ✅ |
| Pixel 7 | 393 | 851 | ✅ |
| Galaxy S20 | 360 | 800 | ✅ |
| iPad | 768 | 1024 | ✅ |
| Narrow phone | 360 | 800 | ✅ |

## Files

- `docs/HEADLESS_VISUAL_TESTING.md` — Strict testing recipe
- `artifacts/frontier-al/script/visual-smoke.cjs` — Visual smoke test
- `artifacts/frontier-al/package.json:24` — `smoke:visual` script
- `FRONTIER_AUDIT_OUTPUT/PHASE5B_VALIDATION_REPORT.md` — CDP validation results
- `FRONTIER_AUDIT_OUTPUT/SCREENSHOTS/` — Validation screenshots
- `C:\Users\domin\AppData\Local\Temp\kilo\cdp_validate.py` — CDP validation script
- `C:\Users\domin\AppData\Local\Temp\kilo\cdp_verify.py` — CDP verify script

## Constraints

- No display, no GPU, no external environment needed (proven headless)
- No CORS weakening for visual testing
- Authentication respected (401 → simulation fallback in prototypes)
- No secrets in screenshots or reports