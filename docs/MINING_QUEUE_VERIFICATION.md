# Mining verification

## Scope

This pass covered the stuck `EXTRACTING…` state and three related mining reports.

- Overlapping requests could leave a parcel marked as mining or allow a same-render double submit.
- A full parcel could return zero resources and still update `lastMineTs`.
- The optimistic mine result increased player balances even though mined resources are stored on parcels until collection.
- Client cooldown displays used the base cooldown while storage applies the AI Lab reduction.

## Changes

- Mining requests now use a synchronous per-parcel in-flight set and clear their own state in `finally`.
- Full storage rejects mining before changing the cooldown. The memory and database storage implementations share the capacity check.
- Mine results update parcel storage in the client cache. Player balances remain unchanged until `Collect All` succeeds.
- The Command Center, Inventory panel, Land Sheet, and cooldown timer use the AI Lab-adjusted duration. The calculation matches storage, including the 60-second floor.

## Automated checks

- Client suite passed with 105 files and 618 tests.
- TypeScript passed with `corepack pnpm exec tsc --noEmit`.
- Mining and game-rules server tests passed with 12 tests across two files.
- The new full-storage test passed against `MemStorage`.

## Limits

- The full server suite was not rerun. Earlier full runs had one timeout in `dbHalt.db.spec.ts`, which passed alone.
- The local database suite could not initialize in this Windows sandbox. Node first failed its user lookup with `uv_os_get_passwd returned ENOMEM`. A test-runner workaround then reached embedded Postgres, where initialization failed while creating a restricted token.
- The reported browser reproduction on plot 5388 was not repeated after the changes.
- No post-change screenshots or on-chain tests were run.
