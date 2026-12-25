import { describe, expect, it } from "vitest";
import { exactly, fromWire, isShadowAction, meant, rat, roundingBound, row, rsub, textOf, verdictOf, worst } from "./continuumShadow";

describe("continuum-shadow/1 numbers", () => {
  it("keeps the double and the number it stands for apart", () => {
    expect(meant(0.8)).toEqual(rat(4n, 5n));
    expect(rsub(exactly(0.8), meant(0.8)).n).not.toBe(0n);
    expect(meant(1e-7)).toEqual(rat(1n, 10_000_000n));
    expect(meant(-0.25)).toEqual(rat(-1n, 4n));
  });

  it("calls a gap rounding only when float64 can explain it, not because it is small", () => {
    const bound = roundingBound(10, rat(300n)); // 240 operations on numbers up to 300: about 8e-12
    expect(verdictOf(rat(0n), bound)).toBe("equal");
    expect(verdictOf(rat(1n, 10n ** 13n), bound)).toBe("rounding");
    expect(verdictOf(rat(-1n, 10n ** 13n), bound)).toBe("rounding");
    expect(verdictOf(rat(1n, 10n ** 9n), bound)).toBe("different");
    expect(verdictOf(rat(1n, 10n ** 30n), rat(0n))).toBe("different"); // whole collected units have no allowance
  });

  it("never turns a missing answer into a match, and the worst row decides", () => {
    expect(row("iron", rat(1n), null, rat(1n)).verdict).toBe("missing");
    expect(worst(["equal", "rounding", "missing"])).toBe("missing");
    expect(worst(["missing", "different", "equal"])).toBe("different");
    expect(worst([])).toBe("equal");
  });

  it("writes numbers for reading without hiding digits", () => {
    expect(textOf(rat(128n))).toBe("128");
    expect(textOf(rat(13n, 2n))).toBe("6.5");
    expect(textOf(rat(1n, 3n))).toBe("0.333333…");
    expect(textOf(rat(-7n, 10n ** 14n))).toBe("-7.00e-14");
    expect(textOf(rat(-3n, 2n))).toBe("-1.5");
  });

  it("refuses malformed engine numbers and actions", () => {
    expect(() => fromWire({ num: "1.5", den: "1" })).toThrow();
    expect(() => fromWire({ num: "1", den: "0" })).toThrow();
    for (const bad of [null, {}, { kind: "wait", ms: 0 }, { kind: "wait", ms: 1.5 }, { kind: "wait", ms: 1e12 }, { kind: "build", building: "bank" }, { kind: "mint" }]) expect(isShadowAction(bad)).toBe(false);
    expect(isShadowAction({ kind: "build", building: "mine" })).toBe(true);
  });
});
