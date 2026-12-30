# Private alpha: deployment

Status: **prepared, not deployed** (2026-12-29). Settings: [FLY_CONFIGURATION.md](FLY_CONFIGURATION.md). Database: [ALPHA_DATABASE.md](ALPHA_DATABASE.md).

One always-running instance serves the page, the API and the live connection from one HTTPS address. Invitation only, test resources only,
no wallet and no blockchain key. Officer careers, betting, NFT delivery, wallet sign-in and developer tools are not available.

## Steps

1. `pnpm verify:full` passes on the exact commit, with a clean tree. Kilo has accepted that commit. The owner has said yes to deploying.
2. Export that commit with `git archive` into an empty folder. **Never deploy from a working checkout**: `.local` holds databases and test keys.
3. Attach the empty database, then apply the migrations through `fly mpg proxy`. Do this before the first start.
4. Set `SESSION_SECRET` and `ADMIN_KEY`: random, at least 32 characters, never printed. Keep the administration key in a private local file.
5. `fly deploy --ha=false` from the exported folder. `--ha=false` matters: a second instance would run the world twice.
6. Check: `/health` answers 200; `/api/game/state` answers 401; `/api/dev/tools/state`, `/api/markets` and `/api/auth/nonce` answer 404.
7. Create one invitation for the owner. Friends are invited only after Kilo's GO and the owner's yes.

Going back: [ALPHA_ROLLBACK.md](ALPHA_ROLLBACK.md).
