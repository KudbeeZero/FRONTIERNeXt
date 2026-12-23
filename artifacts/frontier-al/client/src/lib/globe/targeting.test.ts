import { describe, expect, it } from "vitest";
import { LOCK_SECONDS, lockOn } from "./targeting";

describe("territory lock-on indicator", () => {
  it("starts wide and faint when a territory is targeted", () => {
    const s = lockOn(0, false);
    expect(s.bracketScale).toBeCloseTo(2.2, 6);
    expect(s.bracketOpacity).toBeCloseTo(0.35, 6);
    expect(s.locked).toBe(false);
  });

  it("closes in on the plot and locks after LOCK_SECONDS", () => {
    const s = lockOn(LOCK_SECONDS, false);
    expect(s.bracketScale).toBeCloseTo(1, 6);
    expect(s.bracketOpacity).toBeCloseTo(1, 6);
    expect(s.locked).toBe(true);
    expect(lockOn(LOCK_SECONDS * 10, false).bracketScale).toBeCloseTo(1, 6);
  });

  it("closes in steadily, never widening on the way", () => {
    let last = Infinity;
    for (let t = 0; t <= LOCK_SECONDS; t += LOCK_SECONDS / 20) {
      const { bracketScale } = lockOn(t, false);
      expect(bracketScale).toBeLessThanOrEqual(last + 1e-9);
      last = bracketScale;
    }
  });

  it("keeps scanning once locked", () => {
    expect(lockOn(2, false).sweepAngle).not.toBeCloseTo(lockOn(3, false).sweepAngle, 3);
  });

  it("under reduced motion is locked at once and holds still", () => {
    for (const t of [0, 0.3, 5]) {
      const s = lockOn(t, true);
      expect(s.locked).toBe(true);
      expect(s.bracketScale).toBe(1);
      expect(s.sweepAngle).toBe(0);
      expect(s.breathe).toBe(1);
    }
  });
});
