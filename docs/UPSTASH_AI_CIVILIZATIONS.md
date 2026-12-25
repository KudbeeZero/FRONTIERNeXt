# AI civilizations: architecture and plan

**See also:** [FRONTIER_AI_CIVILIZATION_PLAN.md](./FRONTIER_AI_CIVILIZATION_PLAN.md) (roadmap Phase 27) for the wider civilization plan; the Box here stays optional and advisory.
**Status:** plan only. Nothing here is built. No Upstash account, Box, schedule or database was created, and nothing was spent.
**Docs and prices read:** 2026-12-19. Re-check them before buying anything.

## 1. Recommendation

1. Build the safety layer first (interface, validator, audit log, off switch). It needs no Upstash.
2. Treat an Upstash Box as an optional "brain" that **suggests** moves. The game server decides and applies them.
3. Let the game side call the Box. The Box never calls the game.
4. Pilot with KRONOS, in shadow mode (suggestions logged, not applied).
5. Before paying for Boxes, compare against calling a model API directly from a local worker. For one decision at a time it is cheaper and has less to secure.

## 2. What the game does today

| Area | Fact | Where (under `artifacts/frontier-al/`) |
|---|---|---|
| AI turns | In-process timer, default every 120 s (floor 30 s), only if `AI_ENABLED=true` | `server/routes.ts`, `server/util/backgroundIntervals.ts` |
| Faction logic | Rule-based. NEXUS-7 attacks weak plots, KRONOS defends and counters NEXUS-7, VANGUARD raids rich plots, SPECTRE stockpiles then strikes | `server/storage/ai-engine.ts` |
| Randomness | Uses `Math.random()` and `Date.now()`, so runs cannot be replayed | same |
| Limits | One major action per faction per turn, 60 s attack cooldown, 12 AI battles at once | same |
| Gap | `deployAttack` skips the cooldown, commander and concurrent-attack checks for AI players. AI limits exist only in the AI loop | `server/storage/db.ts` |
| Fog of war | Positions and owners are public. Other humans' stored resources and balances are zeroed. AI economies are public | `server/stateScope.ts` |
| Commander | Deterministic, offers buttons, never acts by itself | `server/commander/engine.ts`, `shared/commander.ts` |
| Replay protection | Two-phase claim/record guard | `server/idempotencyGuard.ts` |
| Not present | World Director, diplomacy, faction memory | — |

A second AI loop exists in `server/storage/mem.ts`. Keep it in step or retire it.

## 3. What the Upstash Box docs say

Pages were read through a tool that summarises them. Verify exact limits on the page before relying on them.

| Topic | Documented | Source |
|---|---|---|
| Lifecycle | States: creating, idle, running, paused, error, deleted. Auto-pause when idle: 1 h free, 6 h paid. Paused boxes keep disk and environment; new work wakes them. Deletion is permanent | [how it works](https://upstash.com/docs/box/overall/how-it-works.md) |
| Keep alive | Paid plans only. Cannot pause. Billed for all open time | [keep alive](https://upstash.com/docs/box/overall/keep-alive.md) |
| Agents | Claude Code, Codex, OpenCode, Cursor, Antigravity, or a custom one. You supply the model key | [quickstart](https://upstash.com/docs/box/overall/quickstart), [agent](https://upstash.com/docs/box/overall/agent.md) |
| Structured output | `responseSchema` (Zod) on `agent.run()` only; typed value in `result.result` | [agent](https://upstash.com/docs/box/overall/agent.md) |
| Run controls | `timeout` in ms, **no default**. `maxRetries` default 0. Claude Code only: `maxBudgetUsd`, `maxTurns`, `disallowedTools`. `onToolUse` hook. Runs report cost | [agent](https://upstash.com/docs/box/overall/agent.md) |
| Shell | SDK waits 10 min by default; if the request gives up, the command keeps running | [shell](https://upstash.com/docs/box/overall/shell.md) |
| Schedules | 5-field cron, UTC; shell or agent prompt; optional timeout and completion webhook | [schedules](https://upstash.com/docs/box/overall/schedules.md) |
| Snapshots | Save disk and agent config. **Not** restored: network policy, attached headers, size, keep-alive, init command, schedules, directly passed API key. Environment variables are restored | [snapshots](https://upstash.com/docs/box/overall/snapshots.md) |
| Secrets | Environment variables are readable by all code in the box. Attached headers are injected by a proxy (HTTPS 443 only, fixed at creation) and never enter the box | [security](https://upstash.com/docs/box/overall/security.md), [attach headers](https://upstash.com/docs/box/overall/attach-headers.md) |
| Network | `allow-all` (**default**), `deny-all`, or a `custom` allowlist of domains and CIDRs. Private IP ranges are always blocked | [network policy](https://upstash.com/docs/box/overall/network-policy.md) |
| Public URLs | **No authentication by default**; bearer or basic auth optional; no expiry mentioned; a request wakes a paused box | [public URLs](https://upstash.com/docs/box/overall/preview.md) |
| API keys | Created in the console. Read-only keys can read logs and files and run commands as a separate user | [security](https://upstash.com/docs/box/overall/security.md) |
| Ephemeral box | Lives up to 3 days. **No agent**, so not usable for this | [ephemeral](https://upstash.com/docs/box/overall/ephemeral-box.md) |
| Plans | Free: 10 boxes, 5 CPU hours/month. Pay as you go: $0.10/$0.20/$0.40 per active CPU hour (Small 2 vCPU 4 GB / Medium 4, 8 / Large 8, 16), storage $0.10 per GB-month. Keep-alive: $8/$16/$32 per box-month. Region us-east-1 | [pricing doc](https://upstash.com/docs/box/overall/pricing.md), [pricing page](https://upstash.com/pricing/box) |

The pricing pages disagree with themselves: some tables show 2 vCPU / 4 GB / 10 GB for every size.

**Not found in the pages read.** Do not design as if these exist:

- A way to cancel an agent run (only the timeout).
- Webhook payload format or signature.
- Structured output on scheduled runs.
- API rate limits, or an account spending cap for Box.
- Whether waiting for a model reply counts as "active CPU", and whether a CPU hour is per box or per vCPU.
- Whether the network policy also covers the agent's own model calls.
- Which model IDs the built-in agents accept.
- Whether one box may run two agent runs at once.
- Scoped keys beyond full and read-only.

## 4. Rules that do not bend

- The game server is the only writer of game state.
- Workers get **no database credentials, no wallet keys, no admin key**.
- No autonomous financial transactions. No ALGO, ASCEND or NFT moves. **No MainNet.**
- A worker returns data, never code or SQL that the server runs.
- If a worker is slow, broken or switched off, the game keeps running.

## 5. Shape

```
 Postgres  <-->  GAME SERVER (authoritative)
                  scheduler -> observation builder -> [brain] -> validator -> game actions
                  memory, diplomacy, audit log, off switch          ^
                        |  observation                              | proposal
                        v                                           |
                 FACTION WORKER (separate process: narrow token, Box key, model key)
                        |  agent.run(prompt, responseSchema, timeout)
                        v
                 UPSTASH BOX (optional, one per faction, locked-down egress)
```

The **server owns the schedule**, not Box schedules: scheduled runs have no documented structured output, and webhooks have no documented signature.

## 6. Who the actors are

| Actor | Objective | Can propose | Cannot |
|---|---|---|---|
| NEXUS-7 | Grow territory | claim, attack, mine, collect, diplomacy | anything outside the action list |
| KRONOS | Hold and fortify; counter NEXUS-7 | upgrade defense, attack, mine, collect, diplomacy | same |
| VANGUARD | Raid high-value plots | attack, mine, collect, diplomacy | same |
| SPECTRE | Build wealth, strike selectively | claim, attack, mine, collect, diplomacy | same |
| World Director | Keep the world lively and balanced | announce events picked from a server-side catalogue, within frequency limits | own land, attack, change balances or ownership |
| Personal AI commander (future) | Advise one player | the existing `CommanderAction` buttons | act without the player's click; see more than that player sees |

### Faction abilities

All long-term state lives in the game database. A Box's disk is disposable.

| Ability | Design | Who enforces |
|---|---|---|
| Strategic memory | Short notes per faction (cap 50, 280 chars each), returned in the next observation | Server trims and stores |
| Individual objectives | Versioned config per faction, set by the owner | Server |
| Economic planning | Brain sees own balances and yields, proposes spends from the action list | Validator checks costs |
| Diplomacy | New treaty records: propose, accept, reject, break. Structured fields, no free text to other actors | Server (attack on an ally is rejected until the treaty is broken) |
| Expansion | `claim_plot` within range. A game record only; no payment or mint | Validator |
| Military | `attack` with server-set cost | Validator and `deployAttack` |
| Historical relationships | Score per pair, computed by the server from battles and treaties | Server only; brains cannot write it |
| Scheduled decisions | One "slot" per faction per interval, e.g. hourly | Server scheduler |

## 7. One interface, three backends

```ts
export type FactionId = "NEXUS-7" | "KRONOS" | "VANGUARD" | "SPECTRE";
export type ActorId = FactionId | "WORLD_DIRECTOR";

export interface DecisionLimits {
  timeoutMs: number;       // 60_000
  maxActions: number;      // 3, of which at most 1 attack or claim
  maxCostUsd: number;      // 0.05
}

export interface FactionBrain {
  readonly id: "deterministic" | "local-worker" | "upstash-box";
  decide(obs: Observation, limits: DecisionLimits, signal: AbortSignal): Promise<Proposal>;
}
```

| Backend | What it is | Use |
|---|---|---|
| Deterministic | Today's rules as a pure function with a seeded random source and injected clock | Default, tests, fallback |
| Local worker | Separate process on our own machine; rules or a direct model call | First autonomous step |
| Upstash Box | Same worker, but the thinking runs in a Box | Optional, later |

Personal commanders keep the existing `CommanderProvider` interface. It already states that a provider "cannot see anything the rules could not".

## 8. What a worker receives

Built on the server by starting from `scopeGameStateFor(state, factionPlayerId)` and then **allow-listing** fields. Never forward the scoped state as-is: it still carries player names and addresses.

```ts
export interface Observation {
  schemaVersion: 1;
  decisionId: string;                 // UUID, one per faction per slot
  actor: ActorId;
  turn: number; issuedAt: number; expiresAt: number;
  objectives: string[];               // server-written
  self: { iron: number; fuel: number; crystal: number; attackReadyAt: number;
          plots: PlotView[] };
  nearby: PlotView[];                 // within attack or claim range, cap 100
  contested: string[];                // parcel ids lost and eligible for reconquest
  battles: { targetParcelId: string; attacker: string; resolvesAt: number }[];
  relations: { actor: string; score: number; treaty: "none" | "truce" | "alliance" }[];
  memory: string[];
  options: ProposedAction[];          // legal moves computed by the server
}
export interface PlotView {
  parcelId: string; plotId: number; lat: number; lng: number; biome: string;
  owner: "self" | "unclaimed" | ActorId | `human:${string}`;   // opaque alias
  defenseLevel: number; richness: number;
}
```

Never included: wallet addresses, player names or other user-written text (prompt-injection risk), other humans' balances or stored resources, secrets, admin routes, sessions.

Sending `options` keeps decisions small and cheap: the brain mostly picks from the list.

**Owner choice:** today positions are public to everyone. A distance-based fog for AI would be stricter than what humans get.

## 9. What a worker returns

```ts
export type ProposedAction =
  | { type: "hold" }
  | { type: "mine"; parcelId: string }
  | { type: "collect" }
  | { type: "upgrade_defense"; parcelId: string }
  | { type: "claim_plot"; parcelId: string }
  | { type: "attack"; targetParcelId: string; troops: 1 | 2 }
  | { type: "diplomacy"; verb: "propose" | "accept" | "reject" | "break";
      with: ActorId; treaty: "truce" | "alliance" }
  | { type: "announce_event"; catalogueId: string };     // World Director only

export interface Proposal {
  schemaVersion: 1;
  decisionId: string;
  actions: ProposedAction[];
  memoryNote?: string;     // max 280 chars
  rationale?: string;      // max 500 chars; logged, never shown to players unfiltered
}
```

No amounts, prices, addresses or balances. The server sets every cost.

## 10. Server validation

Checked in order. Any failure rejects that action and logs why.

1. Off switch is not set.
2. Strict schema parse; unknown fields rejected; size cap 16 KB.
3. `decisionId` was issued to this actor, is unused and not expired (5 min).
4. Action type is allowed for this actor.
5. Within action count limits and the daily quota.
6. Target is re-checked against **current** state: ownership, not water, not already in battle, range (reconquest excepted), resources, treaty.
7. AI limits: one major action, attack cooldown, global cap of 12 AI battles.
8. Apply through the existing storage methods (`mineResources`, `collectAll`, `purchaseLand`, `deployAttack`, `upgradeBase`).

Step 6 and 7 matter because the storage methods do not enforce range, water or the AI limits (see section 2). The AI loop's two direct database writes (cooldown, VANGUARD abandon) should move behind this validator too.

## 11. Safety controls

### Limits (starting values)

| Limit | Value |
|---|---|
| Decisions | 24 per faction per day, 4 for World Director |
| In flight | 1 per actor |
| Run timeout | 60 s (`timeout: 60_000`) plus a worker-side abort |
| Agent turns / per-run budget | `maxTurns: 3`, `maxBudgetUsd: 0.05` |
| Daily spend cap | Server counter from reported cost; over cap means fallback. About 3x the expected daily cost |
| Observation size | About 8,000 tokens |

Also set a spend limit on the model provider account. It is the backstop that does not depend on our code.

### Idempotency

- One row per `(actor, slot)` with a unique key, so two server instances cannot both act.
- Each action goes through the existing guard with a nonce such as `<decisionId>-0` (the guard accepts only letters, digits, `_`, `-`).
- A crash mid-apply leaves the claim "in progress": the action is not repeated.

### Audit log

A new table (new migration; not for production until reviewed): decision id, actor, backend, observation, raw proposal, verdict per action, applied events, model, tokens, cost, duration, timestamps. Append-only. Retain 90 days. No secrets.

### Emergency shutdown

| Level | Action | Effect |
|---|---|---|
| 1 | Database flag, per faction or all, read before every apply | Immediate, no restart |
| 2 | `AI_ENABLED=false` and restart | Stops the AI loop |
| 3 | Revoke the worker token; stop the worker | No new proposals accepted |
| 4 | Delete schedules (there should be none), pause or delete Boxes | Stops Box cost |
| 5 | Revoke the Box API key and the model key | Nothing can restart it |

Test levels 1 to 3 before any live stage.

### Network and secrets (Box)

- Set `networkPolicy` to `custom`, allowing only the model API host. Test whether model calls need it and whether other hosts are really blocked.
- **Re-apply the policy after every restore.** A restored box without it is `allow-all`.
- No public URLs. No git token. No game token or database URL in the box.
- Prefer the model key in attached headers. Whether the built-in agent works that way needs testing; otherwise use a dedicated, low-limit key.
- Disable shell, file and web tools with `disallowedTools`; log `onToolUse` and alert on any use. Test that this holds.
- The Box API key can create boxes, so keep it only in the worker's environment, not in the game server.

### Failure and fallback

| Failure | Response |
|---|---|
| Timeout or error | No retry in that slot; deterministic brain decides |
| Invalid output | Reject, log, use fallback |
| 3 failures in a row | Skip the remote backend for 1 hour, then try one decision |
| Box in `error` or deleted | Recreate from a setup script, re-apply network policy and headers |
| Worker down | Server notices no proposal before expiry and uses fallback |
| Late proposal | Rejected as expired |
| Over spend cap | Fallback until the next day |

Because there is no documented cancel, assume a timed-out run may still cost money. The expiry check stops it from affecting the game.

## 12. Estimated monthly cost

**All figures are estimates, at prices read 2026-12-19.** Model prices are from the [Anthropic pricing page](https://platform.claude.com/docs/en/about-claude/pricing). Upstash does not bill model usage.

Assumptions:

- 30 days. 4 factions at 24 decisions/day plus World Director at 4 = 100/day = 3,000/month.
- 60 s per decision, all billed as active CPU (a worst case; the docs do not say).
- Box agent: 30,000 input and 2,000 output tokens per decision (agent harnesses add large prompts). Direct call: 6,000 and 1,000. These are guesses; measure them.
- No prompt-cache or batch discount. 5 Small boxes, 2 GB disk plus 2 GB snapshots each.

**Box compute:** 3,000 x 60 s = 50 h x $0.10 = **$5.00**
**Storage:** 20 GB x $0.10 = **$2.00** (less if the advertised 10 GB is included)

| Model (input/output per million) | Per decision | Model/month | Total with Box |
|---|---|---|---|
| Haiku 5.5 ($0.10/$0.50) | $0.004 | $12 | **~$19** |
| Haiku 4.5 ($1/$5) | $0.04 | $120 | **~$127** |
| Sonnet 5.5 ($2/$10) | $0.08 | $240 | **~$247** |
| Opus 5.5 ($4/$20) | $0.16 | $480 | **~$487** |

Example: Sonnet 5.5 = 30,000 x $2/1M + 2,000 x $10/1M = $0.06 + $0.02 = $0.08.

| Variation | Estimate |
|---|---|
| Direct model calls, local worker, no Box: Haiku 5.5 | 3,000 x $0.0011 = **~$3** |
| Same, Sonnet 5.5 | 3,000 x $0.022 = **~$66** |
| Keep-alive instead of pay as you go | 5 x $8 = $40 replaces the $7 |
| KRONOS only, 24/day (720/month) | 12 h = $1.20 + $0.40 disk + model: Haiku 5.5 $2.88, Sonnet 5.5 $57.60 |
| KRONOS shadow, 8/day (240/month) | 4 h, inside the free 5 h; model: Haiku 5.5 ~$1, Sonnet 5.5 ~$19 |
| Every faction at today's 120 s tick (86,400/month) | Box $144; model: Haiku 5.5 $346, Sonnet 5.5 $6,912. **Do not do this** |

Whether Box agents accept these model IDs is not verified.

## 13. Pilot plan

| Stage | Work | Must be true before starting | Done when |
|---|---|---|---|
| 0. Foundations | Interface, deterministic brain, observation builder, validator, audit table, off switch | Owner approves the work | Tests show same behaviour as today's rules with a fixed seed; off switch and redaction tested |
| 1. Local KRONOS | Separate worker; rules first, then optional model call in shadow | Stage 0 done; model key and spend limit if a model is used | 7 days, no rule violations, costs match estimate |
| 2. Box shadow KRONOS | One Box, proposals logged only | Owner approves an Upstash account and budget; stage 1 stable | Unknowns in section 3 tested: egress, tool blocking, timeout, billing, model ID, restore |
| 3. Box live KRONOS | Proposals applied on local or TestNet staging | Security review of endpoint and worker; off switch drill | 14 days; invalid proposals under 5%; fallback proven by killing the Box |
| 4. All factions, diplomacy, World Director | One at a time | Stage 3 done; treaty rules agreed; balance limits set | Players report a fair, lively world; costs within cap |
| 5. Personal commanders | Advice only | Separate privacy and pricing review | Per-player limits and opt-in exist |

Production use is a separate decision after stage 3. The outstanding release requirements (migration 0017 deployment, GitHub token revocation, independent security review) still apply.

## 14. Decisions for the owner

1. Use Upstash Box at all, or only a local worker with direct model calls? (Suggested: local first.)
2. Which model, and what monthly ceiling? (Suggested: cheapest that plays well; $25 cap for the pilot.)
3. How often should factions decide? (Suggested: hourly, with today's rules handling upkeep in between.)
4. Should AI have stricter fog of war than humans?
5. Should diplomacy and faction messages be visible to players?
6. May a model ever act in production, or stay in shadow there?
7. How long to keep audit records?
8. Who can trigger the off switch?
