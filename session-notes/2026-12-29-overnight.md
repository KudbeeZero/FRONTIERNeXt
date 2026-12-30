# 2026-12-29, overnight engineering

Start `ec2fba6`. One line of local branches, none pushed, nothing deployed, live game untouched. No migration.

| Branch | Commit | What |
|---|---|---|
| `readiness/recovery-v1` | `24967e6` | Battle settlement and lasting replay in one transaction; two excluded tests back; reset route closed in the alpha; requests up to 100 KB |
| `storage/object-foundation-v1` | `b67e1eb` | Object storage, off |
| `replay/archive-v1` | `bc58b07`, `ba4dab1` | Checkable replay archive with privacy by role |
| `architecture/living-v1` | `849c3fd` | Living Architecture page, development only |
| `replay/interface-v1` | `9c29908`, `d4ba32b` | Replay page, development only |
| `live/redis-safety-v1` | `7799273` | A silent Redis no longer holds up players |
| `backup/vault-v1` | `f942872` | Sealed, checked, thinned backups |
| `research/battle-v2` | `bb2b995` and the last commit | Isolated battle experiment and these documents |

**Learned**
- Fly's copy does not restore with an ordinary `pg_restore`: the extension `pg_attver` has to be left out.
- The guard `ai-presence-events.spec.ts` takes any server list called `events` that is pushed to for a writer of game events. Name such lists differently.
- Half-size glow brought 1 ms, within the noise, and was taken out again.

**Not done:** real storage provider, real Redis provider, load test, real phone, Kilo's check, any deployment.
**Verification:** the `verify:full` stamp of the final commit; targeted runs are listed in the evidence folder.
