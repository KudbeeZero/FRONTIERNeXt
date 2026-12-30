# Feature switches

What is on, what is off, and what may never leave a local computer. Values and examples for every variable: `artifacts/frontier-al/ENV_VARS.md`.
The safe default is what happens when a variable is **not set**.

## Regular game (always on)

Territories, subplots, construction, collecting, trading, battles, Battlefront, War Table, commander, doctrine, campaign guide, officers
(recruit, lead an attack), Armory, Academy lessons, music and effects, graphics setting. None of these needs a switch.

## Experiments

| Switch | Not set | Notes |
|---|---|---|
| `OFFICER_EVOLUTION` | off | Officer careers. Counts only as `true` **and** with `APP_ENV=local`; ignored everywhere else. |
| `OFFICER_EFFECTS` | on, if careers are on | `false` keeps the careers and removes every effect on production, construction and battles. |
| `VITE_LIVING_ARCHITECTURE_ENABLED` | off | Settlements as places you can visit. A build switch; drawing only, no rule or figure changes. |
| `VITE_BATTLE_REPLAY_ENABLED` | off | "Step by step" on a finished battle. A build switch; needs the next one too. |
| `BATTLE_REPLAY_ENABLED` | off | Lets the server answer for replays. Read only. |
| `TERRITORY_MAP_SHARED` | off | One shared answer for the territory map. |
| `AI_GOVERNANCE_SHADOW` | off | Counts and logs what the AI rules would refuse. Changes nothing. |

The client asks the server whether officer careers are on (`enabled` in the officer answer). There is no second switch in the client that
could disagree.

## Private alpha

| Switch | Not set | Notes |
|---|---|---|
| `ALPHA_MODE` | off | Invitation-only game without wallet or blockchain key. Refuses to start with contradicting settings. |
| `VITE_ALPHA_MODE` | off | The matching page build: door, wording, and no engineering pages. |

## Computer players

| Switch | Not set | Notes |
|---|---|---|
| `AI_ENABLED` | off | Computer players act. |
| `AI_HUMAN_PROTECTION` | off | Protection rules for people. |
| `AI_LAUNCH_ATOMIC` | off | One authorization path, and at most one attack per faction at a time. |

The owner's land rules for the AI (6 plots a day, 2 hours apart, half of the free land kept for people) are **not built into this version**.
See MAIN_INTEGRATION.md, "Left out".

## Money

| Switch | Not set | Notes |
|---|---|---|
| `ATOMIC_PURCHASE` | off (always on for LocalNet) | One group for payment, opt-in and plot. |
| `FREE_PURCHASES` | off | Test networks only; refused on MainNet. |
| `ECONOMY_MODE` | test economy | `production` also forces free purchases off. |
| `WALLET_AUTH_REQUIRED` | **on** | Only the text `false` turns it off. |
| `WELCOME_BONUS_SYBIL_CHECK` | **on** | Only the text `false` turns it off. |
| `LIQUIDITY_WALLET` | no split | Receives part of an officer sale when set. |
| `FORCE_NEW_ASA`, `FORCE_NEW_FRONTIER_ASA` | off | Create a new token. Never set these on a real network. |

## Development only

| Switch | Not set | What keeps it local |
|---|---|---|
| Development panel | off | Needs all of: `APP_ENV=local`, not production, LocalNet, chain and database on this computer, and a request from this computer. |
| `LOCAL_TEST_WALLETS` | none | Test identities, inside the development panel. |
| `DEV_ENEMY_TOOL` | off | Also needs the development panel. |
| `DEV_LOGIN_ENABLED` + `VITE_DEV_MODE` | off | Shared test player without a wallet. Refused on MainNet. **`fly.toml` switches both on for the TestNet site on purpose.** |
| `VITE_DEV_AUTOLOGIN` | off | Needs both of the above. |
| `VITE_TEST_GLOBE`, `VITE_DEBUG` | off | Must read `false` before any deployment. |
| `SERVE_BUILT_CLIENT` | off | A local server hands out the finished client. |

## Research, separate from the game

`/lab/continuum` works only where the server switches the lab on, in a local environment. The engine is **not in this repository**: without
`CONTINUUM_ENGINE_DIR` the page says that no engine is configured. No game rule reads anything from it, and no MCP server is part of the game.

## Emergency

`HALT_DB=true` stops every database access and answers 503.

## Optional sound

Music, ambience and effects are part of the repository and were made for this game with its own tools. Spoken lines are not recorded; where one is
missing, the text appears without sound. A file that cannot be loaded leaves silence, never an error in the game.
