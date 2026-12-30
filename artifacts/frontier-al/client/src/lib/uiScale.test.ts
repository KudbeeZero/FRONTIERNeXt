import { describe, expect, it } from "vitest";
import { appliedScale, parseChoice } from "./uiScale";

describe("interface size", () => {
  it("uses the chosen size where it fits, and the largest that fits where it does not", () => {
    expect(appliedScale(1.5, 1920, 1080)).toBe(1.5);
    expect(appliedScale(1.25, 1366, 768)).toBe(1.25);
    expect(appliedScale(1.5, 1366, 768)).toBe(1.42);
    expect(appliedScale(1.5, 1024, 700)).toBe(1.06);
  });
  it("is larger by itself only on large screens, and leaves phones alone", () => {
    expect([[1366, 768], [1536, 864], [1920, 1080], [2560, 1440]].map(([w, h]) => appliedScale("auto", w, h))).toEqual([1, 1, 1.1, 1.25]);
    expect(appliedScale(1.5, 390, 844)).toBe(1);
  });
  it("falls back to automatic for anything it does not know", () => {
    expect(parseChoice("1.25")).toBe(1.25);
    expect([parseChoice(null), parseChoice("9"), parseChoice("auto")]).toEqual(["auto", "auto", "auto"]);
  });
});
