# Roadmap, gates and agent rules: review notes

Saved from a read-only review, 2026-12-30. No tests, builds or servers were run, and no secret or environment files were opened. No web research was done in this review.

## 1. Roadmap and current state

**Roadmap and owners**
- The master roadmap has 27 phases. Phase 25 is the 3-month unit queue. Phase 26 is NFT and on-chain completeness, including the mainnet ASA manager and reserve question. Phase 27 is the AI civilization engine. Phase 6 is wallet and transaction safety, which is funds-gated. Phase 23 names the phases it blocks (3, 5, 6, 7, 14, 16, 17).
- A separate v2 plan (v2.0.0 to v2.1.0) exists. Its Phase 10, "Mainnet gold," includes faction treasuries, which clashes with the master roadmap's Phase 10 (Armory).
- Owner decisions are reserved to the owner under the project rules and the PR rules. One named session is the only merger.
- "v3" is not defined in the repo. It appears only as the algosdk v3 SDK in project docs and as a "TOKENOMICS_V3" research link.
- No treasury phase exists in the master roadmap. The nearest items are the faction-treasury workstreams in the faction economy design document: an off-chain accounting workstream and an on-chain wallet workstream, both gated. Custody and payouts are open owner decisions.

**Treasury today (design level)**
- The treasury is currently a database ledger. On-chain settlement is not built. Some design docs describe a settlement module that is no longer present; see section 5C.
- Refunds and mint retries exist. Refunds are paid from the operator account, which needs an ALGO reserve (see section 4, item 5).
- The word "treasury" is used for three different balances: in-game currency, the protocol ledger, and the treasury account's ALGO balance. Design docs must say which one they mean.
- An ASA's control roles cannot be added after the asset is created. Clearing a role is permanent.

## 2. Gates

| Gate | Defined in | Covers | Gap |
|---|---|---|---|
| `verify:full` / `verify:status` | Project PR rules | Routine merge evidence | Not a money gate |
| `/pr-gate` | pr-gate skill | Mechanical merge check | Still states an older PR limit |
| `/security-pass` | security-pass skill | Security checklist; must invoke the funds reviewer for funds work | Output location should be named |
| `/mainnet-gate` | mainnet-gate skill | Mainnet checks, read-only; PASS needs evidence | Checklist should list every deploy-time setting that differs by network |
| `algo-auditor` | No definition exists | Named in project rules, the mainnet gate, ship, handoff-audit and audit docs | **Blocker.** A gate named in several process files has no definition yet |
| Independent auditor | Activation flag in the ship skill | Second pass for funds | Activation method is not documented |
| Chain scope guard | ship skill | Stops any unit touching the on-chain service code, amounts or destinations | Treasury work cannot run through `/ship` |
| Financial merge rule | PR rules | verify:full PASS, manual CI, independent review, owner approval | Financial rule only |

**No gate exists for a treasury or signer design.** Related coverage is partial: the mainnet gate checks admin settings and key handling at a general level. Nothing gates a design record before code is written.

## 3. Skills that fit each step

| Step | Existing fit | Gap |
|---|---|---|
| Signer or treasury design | None; security-pass covers custody checks only | No design gate or record skill |
| Ledger math outside the on-chain service code | ship, failing-first tests | ship must stop at any chain path |
| On-chain settlement or signing | None; ship forbids it | Needs an owner-gated lane |
| LocalNet ASA, queue, refund | frontier-algorand (LocalNet only; signing material private) | Does not cover settlement or signers |
| Migrations and database isolation | frontier-database | Not treasury-specific |
| Ledger reconciliation | frontier-economy (game-internal balances) | No database-ledger vs on-chain reconciliation |
| Funds-economic review | algo-auditor | **Missing** |
| TestNet verification | Owner-funded test-network smoke script | No skill |
| MainNet readiness | mainnet-gate; dry run planned | Depends on algo-auditor |
| PR and CI mechanics | pr-gate, ci-check, ship, closeout, end-session | Several still state an older PR limit |
| Repo-defined agents | None; the repo defines no project agent types | Subagent types must be generic |

No suitable skill exists for: signer and treasury design, algo-auditor, key custody and rotation, treasury reconciliation, the algosdk v3 migration, or the mainnet ASA role decision.

## 4. HARD RULES and what a separate-signer design needs

Current hard rules cover mainnet gating, a protected branch, deployment workflow definitions, mock data, the globe, a pre-deploy display flag, and AI limits. They do **not** yet cover:

1. **Signer roles.** A separate signing role for each kind of outflow (treasury, refund, faction, mint) is a design requirement. No single key should sign all of them.
2. **Key custody.** Who may touch keys, and where they live, is an open owner decision. A rule that keeps key material out of agent context is a design requirement.
3. **Spend limits.** Limits per signer, per transaction and per day, with approval thresholds, are a design requirement. Each signer should have its own kill switch.
4. **Rekey and multisig policy.** A written policy on rekey, close-out and multisig riders for treasury accounts is a design requirement.
5. **Reserve and runway.** A minimum ALGO reserve with an alert is a design requirement.
6. **Settle-then-mark ordering.** A ledger row may be marked settled only after on-chain confirmation is a design requirement.
7. **Irreversibility.** Clawback and freeze roles are permanent once cleared, and cannot be re-added to an existing asset. A written policy for these roles is required before players hold units.
8. **Audit trail.** An append-only log of every signing event is a design requirement.
9. **Pending decisions.** The mainnet ASA manager and reserve roles are open owner decisions.
10. **Ambiguous "real transaction" rule.** The handoff note says "no real blockchain transactions," while the roadmap relies on TestNet transactions. The rule needs one agreed meaning, including whether TestNet counts.
11. **Proceed-without-asking directive.** The handoff directive to proceed without asking per step conflicts with per-spend and per-merge approval. It needs an explicit carve-out for treasury, signer, asset and spend steps.

## 5. Contradictions in the documents

**A. Token ID and naming**
1. The root instructions file gives the live token as one ASA ID. Several other docs give a different ID.
2. Audit and session docs treat the first ID as live. A data-reconciliation doc says the live TestNet asset is now the second ID, and a session note says the owner wants a new asset with the same name. **Which ID is live is unresolved.**
3. The docs disagree on the token's display name (FRONTIER, $ASCEND, FRNTR), and the project memory and glossary files give different answers.

**B. Gate and merge rules**
4. CI: the session protocol and the ship skill say units merge after CI is green. The PR rules and root instructions say CI is manual and local verification decides. The branch machine requires CI green on every row of its gate matrix.
5. Merge authority: the PR rules and handoff say only the lead or Claude 1 merges. The app-level instructions say the owner approves each merge to main. The branch machine allows merge on green for low-risk lanes.
6. PR limits: the PR rules allow five stacked PRs, with financial PRs never stacked. The session protocol, mainnet readiness flow, ship and pr-gate skills, and chain-of-authority doc still say two. The handoff lists five open draft PRs, one of them financial and not stackable.
7. Branches: the branch machine allows one active implementation branch. The handoff lists three local branches.
8. Precedence: the root instructions say the app file wins on app matters. The PR rules say the PR rules win on PRs, branches, CI and coordination. The root file says neither skill grants authority beyond those files.
9. Stale process: the mainnet readiness flow starts each chat with an older audit skill, while the root instructions and session protocol use `/ship`. The readiness flow and chain-of-authority doc use an audit-waiting state that the session protocol does not define.
10. Subagents: the app instructions say to spawn subagents automatically, while the branch machine forbids recursive subagents. The app file should say one level only.
11. One process document carries an unrelated product title and is misfiled.

**C. Stale roadmap text and design docs**
12. The roadmap still lists a mint-retry worker as a needed item. The worker is already present.
13. Design and audit docs describe a settlement module that is no longer in the code. Those docs must be corrected before anyone builds from them.
14. Some design-doc references to code locations are stale.

## 6. Directions snippets (not written to the repo)

**S1. Target: root `CLAUDE.md`, new HARD RULE under "HARD RULES (app)"**
> Treasury and signers. Agents may read and write treasury design docs, and database ledger code outside the on-chain service code. They may run test-network tests on disposable fixtures. Ask the owner before creating, importing, rotating or funding any key or account, before any test-network transaction that spends owner-funded ALGO, and before any asset reconfiguration. Never read `.env` files, mnemonics or key variables; never print or log key material; never point config at MainNet; never enable a test-only or developer login setting in a MainNet build; never add clawback, freeze, rekey or multisig to an asset without a mainnet-gate PASS and an algo-auditor PASS.

**S2. Target: `docs/HANDOFF.md` HARD RULES**
> The standing directive to proceed without asking per step does not cover treasury, signer, asset, spend or MainNet steps. Each needs the owner's explicit yes in chat, recorded in this baton.

**S3. Target: `.claude/skills/algo-auditor/SKILL.md` (new, read-only)**
> Input: a diff SHA and the funds-path files. Check amount units and rounding; that fee shares sum to the whole; finality from the algod node rather than the indexer; rejection of close-remainder, rekey and clawback riders; replay guards; opt-in before transfer; the refund path and treasury ALGO reserve; ledger-to-chain reconciliation; settle-then-mark ordering. Output PASS, CONCERNS or FAIL, with a file reference for each item. Never PASS on assertion. Never sign, send, deploy or reconfigure.

**S4. Target: `docs/MAINNET_READINESS_FLOW.md`, new gate-table row**
> Treasury or signer design, before any key or account is created. Gate: `/security-pass` on custody plus `algo-auditor` on the design record. Output: a design record covering signer roles, limits, custody choice and kill switch, with owner sign-off.

**S5. Target: `docs/PR_RULES.md` section 6**
> Treasury and signer PRs are always drafts and never stacked. No PR combines key handling with settlement logic. Each merge needs per-merge owner approval. The `docs/audits/` review must name the signers and spend limits it checked.

**S6. Target: a new treasury signer design record (no code)**
> Decide with the owner before any code: signer roles and address separation; custody (key-management service, hardware devices, or derived keys); caps and approval thresholds per signer; minimum ALGO reserve and alert; settle-then-mark ordering; which accounts hold manager and reserve on MainNet. Mark any claim the record cannot back as "untested."

**S7. Target: `docs/HANDOFF.md` NEXT**
> Before any treasury unit, run a doc reconciliation covering the token ID, stale roadmap items and design docs that describe removed code. Do not start settlement code until the design record is signed and algo-auditor is defined.

## 7. Recommended sub-agent plan

The repo defines no agents, so these use generic types: Explore for read-only search, Plan for design, general-purpose for implementation. Each agent works one level deep.

**Treasury plan**

| Step | Agent type | Skill and gate | Must not |
|---|---|---|---|
| 0. Owner decisions: live token ID, meaning of v3, custody, payouts, MainNet asset roles | None; director records answers in the baton | Owner | Any agent deciding these |
| 1. Doc reconciliation (section 5) | General-purpose, docs only | `pr-gate`; `verify:quick`; docs-only | Change code, delete history, touch hosted database or local game ports |
| 2. Inventory of ledger, chain, env and deployment config | Two Explore agents in parallel | None (read-only) | Read env or secret files; start servers |
| 3. Signer design record | Plan, with `security-pass` custody checks | Owner review; `algo-auditor` review once defined | Generate keys, make network calls, write code |
| 4. Define `algo-auditor` | General-purpose, with `skill-creator` | Owner approves the gate change | Grant itself PASS |
| 5. Ledger math (fee split, thresholds, reconciliation) as pure functions outside the on-chain service code | General-purpose, failing-first tests | `ship` (stays outside chain); `verify:full`; `security-pass` | Touch the on-chain service code; send amounts on-chain |
| 6. Settlement worker | General-purpose on LocalNet with `frontier-algorand` and `frontier-database` | `security-pass`; manual CI; independent review; `algo-auditor` PASS; owner merge approval; never stacked | Spend on TestNet or MainNet; use real keys |
| 7. TestNet verification | Operations-type agent | `frontier-algorand`; owner-funded test run, approved per run | Spend owner funds without a yes; use local game ports |
| 8. MainNet readiness | Separate read-only reviewer, never the implementer | `mainnet-gate` plus `algo-auditor` | Change config, env or asset roles |
| 9. Custody and key provisioning | Owner executes; agent reviews config shape only | `security-pass`, `mainnet-gate`, `algo-auditor`, owner go | Create or import keys |

**algosdk v3 roadmap** (assuming algosdk v3 is the target, pending the owner's answer)

| Step | Agent type | Skill and gate | Must not |
|---|---|---|---|
| Complete the algosdk v3 migration items on the roadmap | General-purpose with `frontier-algorand` on LocalNet | `security-pass` if the change moves ALGO; TestNet write needs owner approval | Write to TestNet without the owner |
| Bump the algosdk major | General-purpose | `verify:full`; release-age and catalog pins apply | Disable the supply-chain release-age guard |
| Port mint and transfer code to v3 | General-purpose | TestNet click-test, transaction watcher capture, `security-pass`, owner approval | Merge without all four |

## 8. Questions for the owner

1. Which token ID is live on TestNet, and will the other be retired?
2. Who holds the treasury keys, and what custody model should the design use?
3. Are faction treasuries ever paid out to players?
4. Does "no real blockchain transactions" in the handoff include TestNet?
5. Who will define and run the algo-auditor gate?
6. Which five PRs (#302, #365 to #368) form a stack, and which are independent? #302 is financial and cannot be stacked.
7. Should the treasury design documents be updated to match the intended settlement design?
8. What does "v3 Algorand integration" mean: the algosdk v3 library upgrade, the roadmap phases, or a TOKENOMICS_V3 document?
