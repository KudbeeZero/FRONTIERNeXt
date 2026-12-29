# 2026-12-29: Fly deploy moves to `frontier-v2`

- **What:** `fly.toml` now targets app `frontier-v2` (new Fly account), region `iad` (was `ord`, which
  Fly is closing in early 2027, per the owner), with `HALT_DB = 'false'`. The old app name and host are
  replaced in the workflows, the client backend fallback, the NFT metadata proxy, the TestNet smoke
  script, the secrets template, the tests and the current docs.
- **Left as they were:** session notes, audits, `HANDOFF_LOG.md`, `docs/memory/` (records from July 2026; their
  `fly secrets set -a frontiernext` commands now need `-a frontier-v2`), and
  the `frontiernext-db` Postgres command in `PRODUCTION_READINESS_ROADMAP.md` (no replacement is known).
- **Not verified:** no deploy was made and neither Fly host was reachable from the session.
- **Cutover steps:** `docs/DEPLOY_FLY.md`, "Moving from `frontiernext`".
- **Merge:** owner only, after the new account's `FLY_API_TOKEN` and app secrets are set.
