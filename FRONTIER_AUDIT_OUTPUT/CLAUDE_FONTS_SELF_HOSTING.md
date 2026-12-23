# Blocked web fonts — cause and self-hosting plan (Claude, read-only, 2026-12-22)

## Exact blocked resources
| Request | Referenced from | Blocked by |
|---|---|---|
| `https://fonts.googleapis.com/css2?family=Orbitron:wght@600;700;800;900&family=Inter:wght@300..700&family=JetBrains+Mono:wght@400;500;600` | `client/index.html:110` | `style-src 'self' 'unsafe-inline'` |
| `https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400..700&family=Inter:wght@400..700&family=JetBrains+Mono:wght@400;500;700` | `client/src/components/game/hud/hud.css:8` (`@import`) | `style-src 'self' 'unsafe-inline'` |
| font files on `fonts.gstatic.com` (never requested, because the stylesheets above fail) | — | `font-src 'self' data:` |

CSP source: `server/securityHeaders.ts:12-20`. The `preconnect` hints (`index.html:108-109`) open connections that are never used.

Effect: every family falls back to the visitor's installed fonts (`document.fonts` loaded none in the overnight run). The look differs by machine; the HUD's display face (Chakra Petch) and the global display face (Orbitron) are never shown.

## Where the families are used
- `index.css:50-53`: `--font-sans` Inter, `--font-mono` JetBrains Mono, `--font-display` Orbitron. Tailwind utilities: `font-display` (368 uses), `font-mono` (314), `font-sans` (4).
- `hud.css:28-30`: `--hud-f-display` Chakra Petch, `--hud-f-body` Inter, `--hud-f-mono` JetBrains Mono.

## Recommendation: self-host, keep the CSP exactly as it is
`font-src 'self'` and `style-src 'self'` already allow fonts bundled by Vite. No policy change, and no third-party request (better privacy: no visitor IP sent to Google).

| Package | Version | License | Weights to import |
|---|---|---|---|
| `@fontsource/orbitron` | 5.3.1 | OFL-1.1 | 600, 700, 800, 900 |
| `@fontsource/chakra-petch` | 5.3.1 | OFL-1.1 | 400, 500, 600, 700 |
| `@fontsource-variable/inter` | 5.3.2 | OFL-1.1 | variable (300–700) |
| `@fontsource-variable/jetbrains-mono` | 5.3.1 | OFL-1.1 | variable (400–700) |

All four are older than the workspace's 1-day `minimumReleaseAge` (last published 2026-12-06 / 2026-12-12). OFL-1.1 permits bundling with a proprietary game; keep the license text (shipped in each package) and list the fonts in the third-party notices if the project keeps one.

## Change (one small unit, for whoever holds the checkout)
1. `pnpm --filter @workspace/frontier-al add` the four packages (or add them to the workspace `catalog:`).
2. In `client/src/main.tsx` (or the top of `index.css`), import only the needed files, Latin subset: e.g. `@fontsource/orbitron/latin-700.css` … and `@fontsource-variable/inter` / `@fontsource-variable/jetbrains-mono`.
3. Delete `index.html:108-110` and `hud.css:8`.
4. Inter and JetBrains Mono variable fonts register as `'Inter Variable'` and `'JetBrains Mono Variable'`: put those names first in `--font-sans`, `--font-mono`, `--hud-f-body`, `--hud-f-mono` (keep the old names as fallbacks).
5. Keep `font-display: swap` (Fontsource's default).

## Acceptance checks
- Browser: zero CSP console errors for fonts; `document.fonts` contains Orbitron, Chakra Petch, Inter Variable, JetBrains Mono Variable with status `loaded` after entry; no request to any `fonts.googleapis.com` / `fonts.gstatic.com` host.
- `securityHeaders.spec.ts` (or equivalent): the font and style directives are unchanged (`'self'` only) — a test that fails if a Google origin is ever added.
- Payload: measure the added woff2 bytes in `dist/` (Latin only); before/after screenshots of the HUD and the landing page.
- Visual: compare against the overnight "before" screenshots in `C:\Users\domin\Documents\FrontierEvidence\2026-12-22-overnight\ux\`.
