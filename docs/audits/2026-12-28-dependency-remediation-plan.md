# Dependency remediation plan (2026-12-28)

Source: `pnpm audit` on `d438e4a`: 3 critical, 25 high, 18 moderate, 5 low. No package was upgraded in this work.
"Reach" is what a reading of this repository shows, not a proof that a flaw cannot be used.

## Reach

| Package (installed) | Severity | Where it runs | Reach in this repository |
|---|---|---|---|
| `proxy-addr` 2.0.7 (express) | critical | **server** | Direct: the server trusts one proxy, and rate limits read the client address |
| `drizzle-orm` 0.39.3 | high | **server** | Three `sql.raw` uses found (`server/routes.ts` ×2, `server/storage/db.ts` ×1). They carry ids the server created and fixed column names; none takes text from a request |
| `ws` 8.20.1 | high | **server** | Direct: every open game holds a socket |
| `body-parser` 2.2.2 | high | **server** | Direct: every request with a body |
| `zod` 3.25.76 | high | **server**, client | Direct: input checks. The fix exists only in major version 4 |
| `nanoid` 5.1.11 | high | server (indirect) | No import of ours |
| `ws` 7.5.3, `decode-uri-component` | high | client, through the wallet packages | Only when a player connects a mobile wallet |
| `@xmldom/xmldom` via `pixi.js` | high | none | `pixi.js` is listed in `package.json` but no source file imports it |
| `vite` 7.3.3 | critical/high | development | The development server listens on every network interface (`vite.config.ts`) |
| `orval` 8.9.1 and what it pulls in | critical | code generation only | Reads our own OpenAPI file; never shipped |
| `shell-quote`, `cross-spawn` | critical/high | development scripts | Never shipped |

## Order of work

Each step is one change with `verify:full`, so a failure points at one cause.

1. **Remove `pixi.js`.** Nothing imports it. Smallest change, removes a whole branch of findings. Check: client build and the globe.
2. **Server patch releases:** `proxy-addr` ≥ 2.0.8, `body-parser` ≥ 2.4, `ws` ≥ 8.23. Same major versions. Check: rate-limit tests, request-size limits, live socket reconnect.
3. **`vite` ≥ 7.3.8**, and make the development server listen on `localhost` unless asked otherwise. Check: hot reload, production build, `VITE_*` flags.
4. **`drizzle-orm` ≥ 0.45.2.** Several minor versions apart, and it touches every query. Do it alone, with the database tests, and replace the two `sql.raw` lists in `routes.ts` with `inArray` first.
5. **`orval` ≥ 8.22** and regenerate the clients; compare the generated files.
6. **Wallet packages** (`@perawallet/connect`): wait for a release or a pinned override. Needs a real wallet connection test on TestNet, so it needs the owner.
7. **`zod` 4.** A major version that changes error formats. Plan it as its own project.

Do steps 1 to 3 before any public release. Step 6 needs owner approval because it touches wallet connection.
Keep `minimumReleaseAge` as it is throughout.
