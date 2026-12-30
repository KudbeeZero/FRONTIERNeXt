# Railway TestNet walletless startup

- Branch: `fix/railway-preview-walletless-testnet`.
- Railway preview currently has a healthy Postgres service, but the game server previously exited during startup because its production bundle required both Algorand admin wallet variables.
- Until iteration 3, TestNet may start with both admin wallet variables absent. Chain-admin features remain unavailable. Supplying only one variable still fails closed; MainNet still requires both.
- The Railway preview uses `ALGORAND_NETWORK=testnet`, `APP_ENV=testnet`, `DEV_LOGIN_ENABLED=true`, `VITE_DEV_MODE=true`, `VITE_API_URL=https://frontier-game-preview.up.railway.app`, `AI_ENABLED=false`, and `node dist/index.cjs`. Do not set `VITE_DEV_AUTOLOGIN`.
- The game client previously treated non-Fly hosts as backend-less and sent requests to the old Fly origin. `client/src/lib/backendOrigin.ts` now treats Railway service domains as same-origin; the preview also has an explicit `VITE_API_URL` override.
- Verified the public URL on Railway: faction picker → Enter the Frontier → skip the tag prompt opened the live 3D globe under the `DEV-TEST-COMMANDER` test session. No invitation code was requested.
- Railway HTTP logs show `POST /api/dev/quick-auth` returned 200 and `/api/game/state` returned 200. The same-origin fix stopped the page from falling back to Fly.
- Faction AI remains off: Railway `AI_ENABLED=false`; the server runs faction turns only when this variable is exactly `true`. The separate `AI SIM` control is a visual-only drill, not faction AI.
- Local verification: focused chain client test (9/9), full server suite (154 files / 1,508 passed / 189 skipped), client suite (141 files / 985 passed / 0 skipped), and typecheck passed. Local Node was 24.24.0; the repo requests Node 22.x.
- Draft PR: https://github.com/KudbeeZero/FRONTIERNeXt/pull/373.
- Railway's only environment is `preview`; it tracks this branch. The latest deployment `1ad19ddd-6654-467d-90d9-9487d467805f` succeeded.
- Phone-sized rendering, GitHub CI, and independent review remain to be verified. Do not merge until the required security review and manual CI pass.
