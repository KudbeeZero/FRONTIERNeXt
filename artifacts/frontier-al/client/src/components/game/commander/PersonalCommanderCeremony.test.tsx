import { describe, expect, it } from "vitest";
import { validateCommanderName } from "@shared/personalCommander";
import { SUGGESTED_NAMES, TRANSMISSION } from "./PersonalCommanderCeremony";

describe("Commander introduction", () => {
  it("opens with a short transmission for new and returning players, and never asks for a purchase", () => {
    for (const mode of ["new", "returning"] as const) {
      expect(TRANSMISSION[mode].length).toBeGreaterThanOrEqual(2);
      expect(TRANSMISSION[mode].length).toBeLessThanOrEqual(4);
      for (const line of TRANSMISSION[mode]) expect(line).not.toMatch(/\b(buy|mint|purchase|NFT|wallet|ASCEND)\b/i);
    }
  });

  it("only suggests names the server will accept", () => {
    for (const name of SUGGESTED_NAMES) expect(validateCommanderName(name)).toEqual({ ok: true, name });
  });
});
