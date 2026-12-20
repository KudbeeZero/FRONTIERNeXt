# HANDOFF — the baton (concise)

> Single source of truth for "what's next." Full prior history:
> [docs/HANDOFF_LOG.md](./HANDOFF_LOG.md) (frozen at the baton split) and the git history of this file.
> Protocol: [docs/SESSION_PROTOCOL.md](./SESSION_PROTOCOL.md). One agent runs the loop end-to-end via **/ship**.

## Current baton (2026-12-20)
- **Unit:** Living Territory + Commander + local stack — **PR #298**, branch `feat/living-territory`. Last code change `8a203f3`; the commits after it are docs-only (`0e2cdac` deploy checklist, `dc2d995` this baton). **Ready for review, NOT merged.** CI was fully green on `0e2cdac` and again on `dc2d995`; the commit that carries this wording is docs-only and newer, so read the PR's current head and its checks before merging. Merging auto-deploys the game server.
- **🔴 OWNER ACTION before merge:**
  1. Apply `migrations/0017_living_territory.sql`, then `0018_pending_frontier_transfer_fractional_amount.sql`, to the **production** database by hand (nothing applies them; take a `pg_dump` first; `0018` casts the queue `amount` column, so check existing rows). The local stack database already has both; production state is unknown and was not touched.
  2. `/mainnet-gate` PASS **and** `algo-auditor` PASS (none installed in the agent environment), plus an independent security review and the standing owner security items.
  3. The merge decision itself. No agent merges or deploys this.
- **🔴 OWNER ACTION (carried from the previous baton, not re-checked):** rotate the exposed GitHub token from PR #278; pay the overdue Fly.io invoice (https://fly.io/dashboard/kudbee/billing). The Fly org was suspended, and `HALT_DB=true` (PR #280) keeps the API 503 until turned off.

## LAST RESULT
- PR #298 adds: Living Territory (a base per plot, six buildings, timers, production), the rule-based Commander terminal, atomic land purchase (off unless `ATOMIC_PURCHASE`), a one-command local stack, close-range terrain detail, and a wallet-popup header fix (`Cross-Origin-Opener-Policy: same-origin-allow-popups`).
- Fixes included: mining no longer sticks on "EXTRACTING…", a full plot starts no cooldown, the cooldown shows the AI Lab bonus; the ASCEND transfer queue stores fractional amounts, cannot double-send on overlapping drains, and keeps non-opted-in recipients pending; MainNet config needs explicit `ALGOD_URL`, `INDEXER_URL` and a pinned `ASCEND_ASA_ID`; ASA auto-creation is refused off LocalNet; payments need algod to confirm the same round as the Indexer.
- **Checks:** all 7 GitHub checks passed on `0e2cdac` and again on `dc2d995` (tsc, server and DB tests, coverage gate, client tests, CodeQL, Analyze x3, Cloudflare Pages). Two Cursor checks on the PR are `neutral` and never ran (free-trial limit); they are not a review. CodeQL shows 0 open alerts; three dev-script `js/sql-injection` alerts (#55, #58, #59) were dismissed as false positives by the owner. Locally re-run: server 862 pass, the four chain/config specs 42/42, mining tests pass. Codex reported 873 server tests, not re-run.
- **Not verified:** real LocalNet transfers/opt-in/reconciliation, a real wallet popup, TestNet, MainNet, production; that a MainNet endpoint or ASCEND ID really is MainNet; algod's retention for late payment retries (a late re-submission may get 402); existing queue rows against the `0018` cast. CI green is not a claim about production.
- Detail: `artifacts/frontier-al/docs/audit/2026-12-20-pr-298-no-cost-readiness-review.md`, `docs/MINING_QUEUE_VERIFICATION.md`.
- Earlier merged units (#282–#297: weapon damage/reload/hit notice, kill credit, NFT pictures, War Room, plot dots) are in this file's git history.

## NEXT
1. **After the merge:** confirm `main` CI is green on its real head, rewrite this baton (Current → MERGED), then start the next unit. One PR at a time; do not start before then.
2. NFT queue leftovers (funds-adjacent, LocalNet only, failing test first): mint jobs lost on restart and commander retry stuck on `already_minting`; legacy purchase stores no price, so refunds cannot work; Retry Mint button dead for states it shows; weapon NFTs have no opt-in or delivery endpoint/UI (roadmap M2-5).
3. Confirm the mining collect card and stored counts agree after the fix.
4. UI brief (not started): collapsible/floating panels, immersive mode, menu review, notification centre, responsive matrix (2560×1440 → 360×800), `docs/UI_UX_MENU_AUDIT.md`, `docs/NFT_QUEUE_VERIFICATION.md`; re-capture screenshots after the `data-chrome` change.
5. Roadmap: month 2 still has on-chain sub-plots/upgrades (M2-4). Owner approval required before any sub-plot combat application-code PR; the untracked `docs/SUBPLOTS_AND_TERRAFORMING_AUDIT.md` and `docs/subplot-audit/` need the owner's read first.
6. Owner decisions pending: whether biomes should follow the painted map (affects yields and defence; `GlobeAtmosphere` and `GlobeSpaceProps` are never imported); whether a hit plot gets a protection window; which domain the faction ASAs point at (`frontierprotocol.app/faction/<name>` returns the web page, only `/nft/metadata/*` is proxied); reconfigure ASCEND ASA `764083761`'s on-chain URL (signed by the ASA manager) after confirming which ASA is live (root `CLAUDE.md` says `755818217`).
- Weapon follow-ups: in-flight shots are lost on restart; `feat/combat-convergence` in the roadmap. Armory loads slowly.
- Local dev: `pnpm dev` reload-loops (HMR socket); no Windows native binaries; `reusePort` fails on Windows; `check` rewrites `client/src/components/mission-control/generated.ts`, so restore it; server specs need `--config vitest.server.config.ts`.

## 🛑 HARD RULES / off-limits (absolute)
- No funds/ASA/transfer code toward mainnet without **`/mainnet-gate` PASS + `algo-auditor` PASS** (both required).
- **No production database change, merge or deploy without the owner's explicit go-ahead.**
- **Don't merge `wip/atomic-purchase`**; nothing in `ops/kestra/` may point at mainnet.
- Don't reintroduce mock/demo data into plot/HUD surfaces (they are live, server-driven).
- Don't change globe/combat/canvas behavior outside a scoped, audited unit.
- **Standing mainnet-gate item:** `VITE_DEV_MODE` + `DEV_LOGIN_ENABLED` ship `'true'` in prod `fly.toml` — deliberate for TestNet; M3-4 is the exit path.
- **Do NOT unify `mem.ts`/`db.ts`** game methods (combat/economy divergence risk).
- Pre-deploy: migrations `0000`–`0018` applied (`0017`, `0018` by hand, in order); `VITE_TEST_GLOBE` reads `false`; keep `SESSION_SECRET` stable.
- **Standing owner directive:** proceed without asking when approval is a foregone conclusion; still one-PR-at-a-time and HARD RULES remain absolute.
- One open PR at a time; never commit to `main` directly; never over-claim — say "untested" when untested.
