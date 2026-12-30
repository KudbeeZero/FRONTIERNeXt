# Railway TestNet walletless startup

- Branch: `fix/railway-preview-walletless-testnet`.
- Railway preview currently has a healthy Postgres service, but the game server previously exited during startup because its production bundle required both Algorand admin wallet variables.
- Until iteration 3, TestNet may start with both admin wallet variables absent. Chain-admin features remain unavailable. Supplying only one variable still fails closed; MainNet still requires both.
- The Railway preview should use `ALGORAND_NETWORK=testnet`, `APP_ENV=testnet`, `DEV_LOGIN_ENABLED=true`, `VITE_DEV_MODE=true`, `AI_ENABLED=false`, and `node dist/index.cjs`. Do not set `VITE_DEV_AUTOLOGIN`.
- The preview entry button is the intended phone test path. Verify the public URL, `/health`, and the game landing/globe after Railway deploys this branch.
- Faction AI remains off. No faction AI code or governance settings were changed.
- Local verification: focused chain client test (9/9), full server suite (154 files / 1,508 passed / 189 skipped), client suite (141 files / 985 passed / 0 skipped), and typecheck passed. Local Node was 24.24.0; the repo requests Node 22.x.
- Draft PR: https://github.com/KudbeeZero/FRONTIERNeXt/pull/373.
- Railway's only environment is `preview`; it now tracks this branch. Deployment `25851e37-4b5c-43b0-89b0-d60381f84836` is building.
- Public globe rendering on a phone, GitHub CI, and independent review remain to be verified. Do not merge until the required security review and manual CI pass.
