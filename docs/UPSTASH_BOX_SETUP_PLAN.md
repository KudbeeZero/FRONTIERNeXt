# FRONTIER Upstash Box setup plan

**Status: planning only.** No Box, snapshot, secret, schedule, account setting, or paid resource was created or changed. Prepared 2026-12-20.

**Provider timing:** Inception's official docs say the Mercury API and dashboard remain available through **December 28, 2026**; requests stop and platform data becomes inaccessible after that. A continuing monthly pilot using the existing Inception keys is therefore not viable. Defer provisioning unless the owner explicitly approves a short pilot before that date; a longer pilot needs a different model provider and a revised plan. [Mercury API wind-down](https://docs.inceptionlabs.ai/support/wind-down)

## Read-only inventory

- The installed CLI is `box` **0.4.1**. `box --version`, `box --help`, and the help pages for `create`, `config`, and `env` worked.
- `box list` and the allowed read-only `box get decent-pig-15312` both failed with the exact message **`Error: fetch failed`**. I could not verify remote Box state or configuration.
- No `mcp__upstash__box_*` tools are exposed in this session, so MCP list/get/config/account reads were unavailable.
- The root `.env` contains `UPSTASH_BOX_API_KEY` and the following resource identifiers. Values of keys were not printed.

| Resource | Configured ID | Remote name | State / existence |
|---|---|---|---|
| Candidate agent Box (`AGENT_BOX_ID`) | `decent-pig-15312` | Unverified | Unverified; list/get failed |
| Lab snapshot (`BOX_LAB_SNAPSHOT_ID`) | `e68235ed-e225-48e8-afd1-ba46ad7b09be` | Unverified | Unverified; snapshot inspection was not attempted |
| CFN lint snapshot (`BOX_CFN_LINT_SNAPSHOT_ID`) | `8e99bcec-178a-45c6-81d5-c53ba6f96600` | Unverified | Unverified; snapshot inspection was not attempted |

The snapshot calls were left out because the instruction explicitly prohibited snapshot operations. The IDs above come only from the local variable names and values in `.env`; they do not prove that the remote resources still exist.

## Inception API

- `INCEPTION_API_KEY` and `INCEPTION_API_KEY_2` are both present in root `.env`. Their values were not printed.
- A repository-wide source search found no Inception API call sites and no references to either variable. No application environment currently references them in tracked source.
- Whether a Box or Inception service currently references either key is **unverified** because Box list/get could not reach the API. No Inception account connection was available to inspect.
- The official Inception quick start uses `INCEPTION_API_KEY` and the endpoint `https://api.inceptionlabs.ai/v1`; that domain is the only external host the proposed worker would need. [Inception quick start](https://docs.inceptionlabs.ai/get-started/quickstart)

## Box protocol

I found no definition named "Box protocol" in `docs/UPSTASH_AI_CIVILIZATIONS.md` or repository Markdown. That document does give architectural boundaries: the game server owns state and validation; the Box only proposes; workers receive no database, wallet, or admin credentials; and there are no autonomous financial actions. Those are design rules, not a separately defined Box protocol.

## Proposed setup

If the owner approves a short pilot before the Inception cutoff, use a single small, idle-pausing Box for a **KRONOS shadow pilot** at up to 8 decisions per day. The existing `AGENT_BOX_ID` (`decent-pig-15312`) is the candidate to reuse because it is the only configured agent Box ID. Reuse it only after a read-only check confirms its name, state, network policy, and that it contains no shared or sensitive data. If it is absent or unsuitable, a new isolated Box would be needed. Given the short remaining window, a new Box is not recommended. No Box is being created now.

Keep the game server authoritative. The worker should return proposals only, with no direct game state access, no public URL, and no Box schedule. Use a custom outbound network policy allowing only `api.inceptionlabs.ai`. The worker can use Node's built-in `fetch`, so the plan does not require package registry access.

### Cost estimate

The current [Upstash Box pricing page](https://upstash.com/pricing/box) lists Small at **$0.10 per active CPU hour**, storage at **$0.10 per GB-month**, and Small keep-alive at **$8/month**. The plan uses pay-as-you-go and does not use keep-alive.

Planning estimate for 8 decisions/day over 30 days:

- Assume one CPU core is fully active for 60 seconds per decision: 240 decisions = 4 active CPU hours, or **$0.40/month**.
- Assume 2 GB of retained Box data: **$0.20/month** storage.
- Estimated Box subtotal: **about $0.60/month**. Actual CPU time and retained storage are unknown; the estimate is not a quote.

The official Inception homepage currently lists Mercury 3 at $0.10 per million input tokens and $0.35 per million output tokens. Assuming 30,000 input and 2,000 output tokens per decision, the same 240 decisions would cost about **$0.89/month** for model calls. This is an estimate; no Inception usage or remaining free allowance was inspected. [Inception model pricing](https://www.inceptionlabs.ai/)

Combined estimate: **about $1.49/month**, before retries or other account activity. Set an Inception billing limit of **$25** before adding the key. Inception says the Billing Page limit sends an alert at 80% and blocks requests at the limit; the limit's reset period is not verified, and no cap has been set. [Inception billing limits](https://www.inceptionlabs.ai/blog/midsummer-update)

At 8 decisions/day, the remaining 8-day window would be about 64 decisions: roughly **$0.11 Box compute** and **$0.24 Inception model usage**. If the 2 GB disk cost is prorated for those 8 days, add about $0.05, for about **$0.40 total through December 28**. This estimate excludes any storage charges after the cutoff if the Box remains undeleted. The API expiration matters more than the small estimate: do not create a Box for ongoing use with this provider.

## Secrets and data separation

The Box would need only `INCEPTION_API_KEY`. Do not inject `INCEPTION_API_KEY_2` unless its purpose is confirmed. `UPSTASH_BOX_API_KEY` stays in the operator environment and must not be passed into the Box.

Set the Inception key as a **per-Box environment variable**. The CLI supports `--env` when creating a Box. The CLI's `box env set` is user/account-level and would spread the value to future Boxes, so it must not be used. For a reused Box, use a per-Box MCP environment operation only if available and confirmed; that operation could not be inspected in this session.

The Box must not receive or read `DATABASE_URL`, any `PG*` variable, the game database, `.local/wallets.json`, any admin mnemonic, wallet file, session, or game admin credential. Do not copy root `.env` or mount the local workspace. Give it only the minimal worker code and explicitly allowlisted, sanitized observations.

## Commands and actions to review after approval

These are proposed only and were **not run**. First restore read-only CLI access and confirm the existing candidate:

```powershell
$upstashLine = Get-Content -LiteralPath .env | Where-Object { $_ -match '^\s*UPSTASH_BOX_API_KEY\s*=' } | Select-Object -First 1
$env:UPSTASH_BOX_API_KEY = (($upstashLine -replace '^\s*[^=]+=', '').Trim().Trim('"').Trim("'"))
try {
  & 'C:\Users\domin\AppData\Roaming\npm\box.cmd' list
  & 'C:\Users\domin\AppData\Roaming\npm\box.cmd' get 'decent-pig-15312'
} finally {
  Remove-Item Env:UPSTASH_BOX_API_KEY -ErrorAction SilentlyContinue
}
```

If the candidate fails the read-only review and the owner approves creating a replacement, set the Inception billing cap in the Inception Platform first. Then create one small Box with the key scoped to that Box. This command reads the key from the existing `.env` into the current PowerShell process; it does not write the key into a file or `.box` pin:

```powershell
$rootEnv = Get-Content -LiteralPath .env
$upstashLine = $rootEnv | Where-Object { $_ -match '^\s*UPSTASH_BOX_API_KEY\s*=' } | Select-Object -First 1
$inceptionLine = $rootEnv | Where-Object { $_ -match '^\s*INCEPTION_API_KEY\s*=' } | Select-Object -First 1
$env:UPSTASH_BOX_API_KEY = (($upstashLine -replace '^\s*[^=]+=', '').Trim().Trim('"').Trim("'"))
$env:INCEPTION_API_KEY = (($inceptionLine -replace '^\s*[^=]+=', '').Trim().Trim('"').Trim("'"))
try {
  & 'C:\Users\domin\AppData\Roaming\npm\box.cmd' create --no-repl --no-use --runtime node --size small --name 'FRONTIER KRONOS Shadow' --label 'frontier-kronos' --network-policy custom --allow-domain api.inceptionlabs.ai --env "INCEPTION_API_KEY=$env:INCEPTION_API_KEY"
} finally {
  Remove-Item Env:UPSTASH_BOX_API_KEY,Env:INCEPTION_API_KEY -ErrorAction SilentlyContinue
}
```

Do not run the create command without explicit owner approval in chat. No approval has been given in this unit.
