import { describe, it, expect } from "vitest";
import { parseSinceHours, DEFAULT_SINCE_MS } from "./commanderBriefing";

describe("intelligence route window", () => {
  it("uses the default day when the window is missing or not a number", () => {
    expect(parseSinceHours(undefined)).toBe(DEFAULT_SINCE_MS / 3600_000);
    expect(parseSinceHours("soon")).toBe(DEFAULT_SINCE_MS / 3600_000);
  });
  it("clamps to between one hour and thirty days", () => {
    expect(parseSinceHours("0")).toBe(1);
    expect(parseSinceHours("-5")).toBe(1);
    expect(parseSinceHours("100000")).toBe(720);
    expect(parseSinceHours("12")).toBe(12);
  });
});
