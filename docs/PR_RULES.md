# Pull request rules

Binding for every branch in this repository. The rules are short on purpose. Where
they conflict with an older document, these rules apply to pull requests and the
older document is updated to match.

## Why these numbers

- Review quality falls as a change grows. Reviewers find fewer defects per line
  once a change passes a few hundred lines, and reviews take longer and slip
  past a week. Sources: [Google-style "small PRs" guidance (Zalando)](https://engineering.zalando.com/posts/2017/10/a-plea-for-small-pull-requests.html),
  [Graphite on PR size](https://graphite.dev/guides/best-practices-managing-pr-size),
  [analysis of ~30k developers on PR size](https://dev.to/adadot/does-size-matter-in-pull-requests-analysis-on-30k-developers-1aef),
  [tidyverse on focused PRs](https://code-review.tidyverse.org/author/focused.html).
- Each push runs CI. A pushed fix that fails costs a full run. Batch work locally.
- GitHub's own guidance: concurrency groups with `cancel-in-progress` stop superseded
  runs for one ref ([GitHub docs: control the concurrency of workflows](https://docs.github.com/en/actions/how-tos/writing-workflows/choosing-what-your-workflow-does/control-the-concurrency-of-workflows-and-jobs)).
  Our `ci.yml` already has this. Limiting `push` to `main` makes a PR branch run once, not twice
  ([adamj.eu on avoiding double runs](https://adamj.eu/tech/2025/05/14/github-actions-avoid-simple-on/)).
  Our `ci.yml` already does this too.

## Size

1. **Target: 400 changed lines or fewer** (added plus deleted), counted with
   `git diff --numstat origin/main...HEAD` and excluding lockfiles, generated files and snapshots.
2. **Hard cap: 800 changed lines.** Above that, split the work before asking for review.
   The only exception is a pure mechanical move or rename, and the PR must say so.
3. **Documentation-only PRs** may exceed the cap when the text is the change.
4. **Count, do not estimate.** The PR body states the number.

## Scope

5. **One concern per PR.** Security, infrastructure, feature, UI and refactors are
   separate PRs, even when they touch the same files.
6. **A fix belongs in the PR that introduced the bug** when that PR is still open,
   or in a follow-up PR that names what it fixes.
7. **Do not mix an unrelated cleanup into a feature PR.** Open a separate PR.

## Commits

8. **1 to 5 logical commits per PR.** Each commit builds and its tests pass.
9. **Squash-merge.** The commits are for review navigation, and `main` gets one
   commit per PR with the PR number in the subject.
10. **Conventional subject**: `type(scope): summary`, under 72 characters.
11. **Never force-push a branch that has a review in progress.** Rewrite history
    before the first review, not after.

## Stacking

12. **A dependent PR targets its base branch and opens only after the base is green.**
13. **Rebase onto `main` after the base merges.** Do not merge a stacked PR into a
    branch that is not `main`.

## Lifecycle and CI cost

14. **Open as a draft.** Mark ready only after the local gates pass. Drafts are for
    early design feedback, not for CI.
15. **Local gate before every push:**
    ```
    corepack pnpm --filter @workspace/frontier-al run check
    corepack pnpm --filter @workspace/frontier-al run test:server
    corepack pnpm --filter @workspace/frontier-al run test
    ```
    Push only when all three pass. CI is the second gate, not the first.
16. **Push once per review round.** Address review comments in one commit, then push.
    Do not push every small fix.
17. **Test the failure first.** A behaviour change includes a test that fails before
    the change and passes after. The PR says which test.
18. **Verify before claiming.** "Passes" means the command output, not a memory of it.
    Say "untested" when it is untested.

## Merging

19. **Merge only when CI is green on the exact head commit**, and every review comment
    is resolved or answered.
20. **Funds, ASA, auth and mint code**: no merge without the independent review pass
    recorded in `docs/audits/`. MainNet remains blocked without the mainnet gate.
21. **Delete the branch after merge.** Remove its worktree.

## Open conflicts to resolve

- `CLAUDE.md` says "one open PR at a time." These rules allow a small stack, so the
  owner must choose one rule. Until the owner decides, keep at most two open PRs,
  and say which is blocking which.
