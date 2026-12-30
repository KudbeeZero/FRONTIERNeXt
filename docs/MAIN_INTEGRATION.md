# Local main integration

What becomes the local `main`, what stays out, and how to go back. Local only: nothing here was pushed, deployed or published.

## Where it starts and ends

| | |
|---|---|
| Local `main` before | `7b426cd` (kept as `refs/backup/main-before-integrated-v1`) |
| GitHub `main` | `649041f`, unchanged |
| Candidate branch | `integration/frontier-main-v1` |
| Tag after acceptance | `frontier-local-integrated-v1` (local) |

The candidate descends from both, so local `main` moves forward without a merge. It moves only when `verify:full` has passed on the exact
candidate **and** Kilo reports no blocking regression. The stamp of the commit is the record of the test numbers.

## What is inside

Every step contains the one before it; `git merge-base --is-ancestor` was run for each.

| Work | Commit | Branch | Depends on | Database |
|---|---|---|---|---|
| Economic integrity, paid-purchase recovery | `b192044` | `integration/economic-20261227` | GitHub `main` | - |
| Officer purchase recovery | `493e624` | `fix/officer-mint-recovery` | `b192044` | - |
| Onboarding and first campaign | `bdabe35` | `feat/onboarding-experience` | above | - |
| Large places over the planet | `d438e4a` | `feat/immersive-destinations` | above | - |
| Living command, sound, phone layout | `b2c3f30`, `d5b6ecd`, `802983b`, `ee288e8` | `feat/living-command` | above | - |
| Performance, first part | `34999f0` | `perf/world-refresh` | above | - |
| Performance, second part | `af3dc99` | `perf/velocity-2` | above | - |
| Officer careers, switched off | `4c46abe` | `feat/officer-evolution` | above | `0025` |
| Integration: security updates of packages, two phone fixes, raid wording, documents | branch head | `integration/frontier-main-v1` | above | - |

## Open pull requests

| PR | Relation to the candidate | Recommendation |
|---|---|---|
| #302 | **Not contained.** Financial, conflicts with the current code | Stays on hold; separate decision and review |
| #365, #366 | **Not contained.** Continuum research | Keep apart from the game |
| #367 | **Not contained.** Signing network guard, reviewed | Needs the owner's yes, because it concerns signing |
| #368 | **Contained** (`e8a6658` is an ancestor) | Superseded once the candidate is published |

## Left out on purpose

| Branch | Why |
|---|---|
| `feat/ai04-acquisition-limits` `053b04a` | The owner's land rules for the computer players. Unfinished. **Recommended as the next unit.** |
| `fix/settle-before-rate-change` `e95fb7d` | Changes production settlement; needs a financial review and the owner's decision |
| `feat/continuum-*` with `bbd6dcb` | Research |
| `fix/n5-null-price-purchase`, `fix/purchase-wording` | Replaced by the paid-purchase recovery |
| `fdefacf` | Small start-up guard in the transfer queues; belongs in a financial unit |
| `wip/atomic-purchase` | Off-limits |

About 170 branches, tags and stashes from all local copies were compared. The other branches add nothing or almost nothing that is missing here.

## Security and private material

- The added lines and the history since GitHub `main` were searched for keys, passwords, recovery phrases, environment files and database
  copies. One hit: a made-up session value in a test, named as such.
- Sound: the music, ambience and effects made for this game are in the repository. There are no voice recordings. Whether the sound files
  belong in a public repository is a decision for the publication.
- No copyright, account or key is needed to run the game; a missing sound file leaves silence.

## Packages

Production audit: from 3 critical, 25 high, 18 moderate and 5 low to **0 critical, 6 high, 10 moderate and 3 low**. Updated within the
versions already asked for: `ws`, `nanoid`, `vite`, `proxy-addr`, `body-parser`, `cross-spawn`, `postcss`, `source-map-js`, `@xmldom/xmldom`.

Still open, as release risks:

| Package | Why it was left |
|---|---|
| `drizzle-orm` | The corrected version is six minor versions ahead and touches every database query. Needs its own unit. |
| `zod` | The corrected version is a new major version. Needs its own unit. |
| `ws` 7 and `decode-uri-component` | Inside the old wallet connector of the prologue. Goes away with a new version of the connector. |

## What must be settled before anything is published

1. `fly.toml` switches the development login and free purchases on for the TestNet site.
2. #302, #367 and the packages above.
3. Payments signed in a real wallet were never tested; tests use a stand-in chain.
4. The balance of officer effects, and the missing land rules of the computer players.
5. The author's e-mail address is in the history of every commit, as it already is on GitHub.

## Backups and going back

Bundles in `testLM/backups/` with checksums in `FRONTIER_EVIDENCE/main-v1/MANIFEST.json`. The bundle with all references was restored as a test.

- **Local main:** `git update-ref refs/heads/main refs/backup/main-before-integrated-v1`. Delete the tag as well.
- **A game:** stop it, start the earlier version on the same database. See [DATABASE_MIGRATIONS.md](./DATABASE_MIGRATIONS.md).
- **One switch:** officer careers disappear without `OFFICER_EVOLUTION=true`. See [FEATURE_FLAGS.md](./FEATURE_FLAGS.md).
