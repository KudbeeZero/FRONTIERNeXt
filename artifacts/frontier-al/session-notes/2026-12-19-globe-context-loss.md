# 2026-12-19 — globe recovery after lost 3D context

- `lib/globe/contextRecovery.ts`: rebuilds the Canvas when a lost WebGL context is not restored.
- three.js already handled the restored case; the owner-supplied report overstated it.
- Camera resets to the default view after a rebuild.
- Not checked on a phone.
