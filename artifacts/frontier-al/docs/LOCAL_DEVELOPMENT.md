# Running FRONTIER on your own computer

One command runs the whole game with its own database and its own private
Algorand chain. Nothing here touches TestNet or MainNet, and the ALGO has no value.

## What you need

| Need | Notes |
|---|---|
| Windows 10/11 with **WSL2** and a Linux distribution | `wsl --install` once. Linux and macOS run the chain directly. |
| **Node 22 or newer** | |
| Workspace dependencies | `corepack pnpm install` from the repo root |
| About 2 GB free disk | chain, database and built client |

Docker and AlgoKit are not needed. The chain is the official `go-algorand` node
(version pinned in `ops/localnet/install.sh`, checksum verified) running in dev
mode with the same ports and token as AlgoKit LocalNet. It installs itself into
`~/frontier-localnet` inside WSL on first run.

If `pnpm` is not on your PATH, write `corepack pnpm` wherever this page says it.

## Start and stop

From the repo root:

```bash
corepack pnpm local                # start in this window; Ctrl+C stops everything
corepack pnpm local --background   # start and return the prompt
corepack pnpm local --stop         # stop, including anything a crashed run left behind
```

Then open **http://localhost:5000**. On the landing page (`/landing`) or the
faction screen you can enter without a wallet as a local test player.

`--background` writes its output to `artifacts/frontier-al/.local/stack.log`.
`--rebuild` forces a client build. `--reset` **erases the local database and
chain**; it is the only command here that destroys data.

Start-up runs these checks and stops with a message if one fails: Node version,
WSL, free ports, database migrations, node and wallet service answering with the
private chain's genesis ID, funded test accounts, server `/health`, and
`/api/blockchain/status` reporting `localnet` and ready.

## What runs where

| Part | Address | Reachable from |
|---|---|---|
| Game | `127.0.0.1:5000` | this computer |
| PostgreSQL (bundled binaries) | `127.0.0.1:5544` | this computer |
| Chain relay (Windows only) | `127.0.0.1:4101` | this computer |
| Algorand node and wallet service | WSL ports `4001`, `4002` | this computer |

Windows-to-WSL `localhost` forwarding is not dependable on every machine, so the
launcher looks up the WSL address at each start and relays `127.0.0.1:4101` to it.
The game, the browser and the safety checks only ever see loopback. The relay
forwards only to loopback or private addresses, and only after the node there has
identified itself as this private chain.

Because the game listens on `127.0.0.1` only, a phone on your network cannot
open it. Use the browser's device toolbar for phone layouts.

### A second game next to the first

`LOCAL_INSTANCE=1` (up to `9`), started **from another checkout**, runs a separate
game with its own database, chain and accounts: game `5010`, PostgreSQL `5554`,
relay `4111`, node `4011`/`4012`, chain data in `~/frontier-localnet-1`. Each
further number adds ten. `LOCAL_PORT` still picks the game's port. Starting,
stopping or resetting one leaves the other alone; pass the same `LOCAL_INSTANCE`
to `--stop` and `--reset`.

## Data, accounts and secrets

Everything lives in `artifacts/frontier-al/.local/` (ignored by git):

| File | Holds |
|---|---|
| `pg/` | the database: players, territories, buildings, resources, purchases, commander history |
| `state.json` | the generated database password and session secret |
| `wallets.json` | the game treasury and the players Alice, Bravo and Charlie (LocalNet only) |
| `stack.log` | output of a background run |

The chain's own data is in `~/frontier-localnet/net` inside WSL. Stopping keeps
all of it. Never reuse these wallets or passwords anywhere else.

## Development panel

The **Dev** button appears only when all of these hold: `APP_ENV=local`, not a
production build, `ALGORAND_NETWORK=localnet`, and both the database and the
chain on loopback. Its server routes also refuse any request that does not come
from a browser on this computer under a local host name.

It can switch test players, grant resources, advance game time, finish
construction, make an AI faction settle next to you or attack you, check NFT
ownership on the chain, list and reconcile purchases, and reset the world (you
must type `RESET`).

## Settings

The launcher sets these itself; you do not need a `.env` file.

| Setting | Local | TestNet (staging) | MainNet (production) |
|---|---|---|---|
| `APP_ENV` | `local` | `testnet` | `mainnet` |
| `ALGORAND_NETWORK` | `localnet` | `testnet` | `mainnet` |
| `DATABASE_URL` | loopback, generated | its own database | its own database |
| Treasury wallet | generated in `.local/` | its own, funded from the TestNet faucet | its own, in a secrets manager |
| `ATOMIC_PURCHASE` | always on | `true` to turn on | not available |
| `FREE_PURCHASES` | commander avatars only | optional | refused at start-up |
| `DEV_LOGIN_ENABLED` | on | optional | refused at start-up |
| Development panel | on | off | off |

`LOCAL_FREE_PURCHASES=false corepack pnpm local` also charges for commander
avatars. Land is always paid for with local ALGO.

The server refuses to start when the settings mix environments, and a database
remembers the first `APP_ENV` that used it.

## Tests

```bash
corepack pnpm --filter @workspace/frontier-al run check         # types
corepack pnpm --filter @workspace/frontier-al run test          # client
corepack pnpm --filter @workspace/frontier-al run test:server   # server, no database
corepack pnpm --filter @workspace/frontier-al run test:db:local # database tests
```

`test:db:local` creates a temporary PostgreSQL and deletes it afterwards. Do not
point `test:server:db` at the game's database: those tests drop tables.

## When something goes wrong

| Message | What to do |
|---|---|
| `The local stack is already running` | `corepack pnpm local --stop` |
| `Port 5000 (game) is in use by another program` | Close that program, or set `LOCAL_PORT` |
| `The local chain did not become ready` | `wsl --shutdown`, then start again. Data is kept. |
| `WSL with a Linux distribution is required` | `wsl --install`, restart Windows |
| The window was closed and ports stay busy | `corepack pnpm local --stop` |
