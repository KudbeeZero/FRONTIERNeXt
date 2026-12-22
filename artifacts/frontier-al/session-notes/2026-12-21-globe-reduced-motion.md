# 2026-12-21 — Reduced motion for the territory flight

**What:** when the player prefers reduced motion, a flight to a selected territory starts already finished, so the view jumps without a sweep. Ordinary motion is unchanged.

**Why:** Phase 3B requires reduced-motion support for the cinematic globe. The camera already flew to territories; it ignored the preference.

**Verification:** flight tests 3/3 (the reduced-motion test failed before the helper existed); type check clean. Not yet verified in a browser; the browser acceptance test is part of the next unit.

**Not in this change:** return to previous viewpoint, the tactical targeting indicator, mobile layout, Review Resources panel check, and the browser recording.
