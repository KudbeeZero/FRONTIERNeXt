# 2026-12-21 — Reduced motion for the territory flight

**What:** when the player prefers reduced motion, a flight to a selected territory starts already finished, so the view jumps without a sweep. Ordinary motion is unchanged.

**Why:** Phase 3B requires reduced-motion support for the cinematic globe. The camera already flew to territories; it ignored the preference.

**Verification:** flight tests 3/3 (the reduced-motion test failed before the helper existed); type check clean. Not yet verified in a browser; the browser acceptance test is part of the next unit. Later in the same PR the reduced-motion flight was verified in a headless browser: the camera reaches the plot on the first frame (see 2026-12-21-commander-action-lifecycle.md).

**Not in this change:** return to previous viewpoint, the tactical targeting indicator, mobile layout, Review Resources panel check, and the browser recording.

**Review fixes:**
- Toggling reduced motion while a territory is selected no longer starts a new flight. The preference is read from a ref, so only a new target or fly request moves the camera.
- The original territory-flight tests were accidentally overwritten in the first commit. They are restored from main, and the reduced-motion tests are added alongside them (7 tests in the file at that commit; 12 after the later clock changes).

**Known gap:** the wiring from the preference into the controller (the ref and the flight start) has no direct test; the helper it calls is tested. A browser check is the verification for the wiring.
