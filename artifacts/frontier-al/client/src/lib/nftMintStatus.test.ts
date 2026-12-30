import { describe, expect, it } from "vitest";
import { missingRecordInterval, plotMintCard } from "./nftMintStatus";

describe("plotMintCard", () => {
  it("offers Retry Mint only for a plain failed mint", () => {
    expect(plotMintCard("failed")).toEqual({ kind: "retry", label: "Mint failed — tap Retry" });
  });

  it("shows minting without a retry", () => {
    expect(plotMintCard("minting")).toEqual({ kind: "minting", label: "Minting…" });
  });

  it("explains a refund that is owed instead of offering a retry the server refuses", () => {
    const card = plotMintCard("refund_pending");
    expect(card.kind).toBe("refund");
    expect(card).toMatchObject({ label: expect.stringMatching(/refund/i) });
  });

  it("tells the player when the refund did not go through, with no retry", () => {
    const card = plotMintCard("refund_failed");
    expect(card.kind).toBe("refund");
    expect(card).toMatchObject({ label: expect.stringMatching(/refund.*(not|could not|did not)/i) });
  });

  it("shows nothing for finished or unknown states", () => {
    for (const status of ["delivered", "refunded", undefined, "something_new"]) {
      expect(plotMintCard(status)).toEqual({ kind: "none" });
    }
  });
});

describe("missingRecordInterval", () => {
  it("asks often right after a purchase and rarely later, so a large roster stays under the request limit", () => {
    expect(missingRecordInterval(0)).toBe(5_000);
    expect(missingRecordInterval(2)).toBe(5_000);
    expect(missingRecordInterval(3)).toBe(60_000);
  });
});
