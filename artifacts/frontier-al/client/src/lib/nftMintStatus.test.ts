import { describe, expect, it } from "vitest";
import { plotMintCard } from "./nftMintStatus";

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
    for (const status of ["delivered", undefined, "something_new"]) {
      expect(plotMintCard(status)).toEqual({ kind: "none" });
    }
  });
});

describe("plotMintCard, review and refund outcomes", () => {
  it("tells the player a purchase is under review, with no retry", () => {
    const card = plotMintCard("under_review");
    expect(card.kind).toBe("refund");
    expect(card).toMatchObject({ label: expect.stringMatching(/review/i) });
  });

  it("tells the player the payment was refunded", () => {
    const card = plotMintCard("refunded");
    expect(card.kind).toBe("refund");
    expect(card).toMatchObject({ label: expect.stringMatching(/refunded/i) });
  });
});
