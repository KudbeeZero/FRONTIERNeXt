# Private alpha (branch `feat/private-alpha`, local only)

Adds an invitation-only mode, off unless `ALPHA_MODE=true` on the server and `VITE_ALPHA_MODE=true` in the build.

- Door before every other route; invitations, personal keys, switching accounts off, key replacement; administration panel.
- Migration `0026`: two new tables.
- No wallet, no blockchain key, free purchases with test resources, wording without ALGO.
- Engineering pages, the public website and the story prologue are left out.

## Audit checklist
- [ ] With both switches off, the game behaves as before
- [ ] No request reaches the game without a signed-in tester
- [ ] Codes and keys never appear in logs or answers after they were shown once
- [ ] `verify:full` on the final commit (**not run yet**)
- [ ] Kilo's independent decision

Not to be published without the owner's approval.
