import { describe, expect, it } from "vitest";
import type { LandParcel } from "@shared/schema";
import { claimedAscendAmount, claimMessage, pendingAscendTotal } from "./ascendPending";

const DAY = 86_400_000;
const plot = (over: Partial<LandParcel>) =>
  ({ id: "p", ownerId: "me", ascendAccumulated: 0, ascendPerDay: 1, lastAscendClaimTs: 0, ...over }) as LandParcel;

describe("pendingAscendTotal", () => {
  it("uses the server figure as-is (the server already includes accrual since the last claim)", () => {
    const parcels = [plot({ ascendAccumulated: 2.5, lastAscendClaimTs: Date.now() - 10 * DAY }), plot({ ascendAccumulated: 1 })];
    expect(pendingAscendTotal(parcels, "me")).toBe(3.5);
  });
  it("ignores other players' plots", () => {
    expect(pendingAscendTotal([plot({ ownerId: "you", ascendAccumulated: 9 })], "me")).toBe(0);
  });
});

describe("claimedAscendAmount", () => {
  it("reads the amount the server paid", () => {
    expect(claimedAscendAmount({ success: true, claimed: { amount: 4.2 } }, 99)).toBe(4.2);
  });
  it("falls back only when the response has no amount", () => {
    expect(claimedAscendAmount({ success: true }, 3)).toBe(3);
  });
});

describe("claimMessage", () => {
  it("announces ASCEND only when the server says it was paid", () => {
    expect(claimMessage({ success: true, claimed: { amount: 4.2 } }, 99)).toMatchObject({ title: "ASCEND Claimed", description: "+4 ASCEND added to your balance." });
    for (const answer of [{ success: false, reason: "wallet_not_opted_in" }, { success: false }, {}, null, undefined]) {
      const m = claimMessage(answer, 7);
      expect(m.title).toBe("Nothing claimed yet"); expect(m.variant).toBe("destructive"); expect(m.description).not.toMatch(/7|added/);
    }
    expect(claimMessage({ success: false, reason: "wallet_not_opted_in" }, 7).description).toMatch(/wallet has not accepted ASCEND/i);
  });
});

describe("ascendRatePerDay", () => {
  it("is the rate the server pays (from improvements), not the stored column", async () => {
    const { ascendRatePerDay } = await import("./ascendPending");
    const { calculateAscendPerDay } = await import("@shared/schema");
    const p = plot({ ascendPerDay: 1, improvements: [] } as Partial<LandParcel>);
    expect(ascendRatePerDay(p)).toBe(calculateAscendPerDay([]));
    expect(ascendRatePerDay(p)).not.toBe(1);
  });
});
