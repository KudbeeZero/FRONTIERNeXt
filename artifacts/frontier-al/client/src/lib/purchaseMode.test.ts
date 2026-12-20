import { describe, expect, it } from "vitest";
import { networkName, purchaseButtonLabel, purchaseNote } from "./purchaseMode";

describe("purchase labels", () => {
  it("never shows a price on a free claim", () => {
    const mode = { free: true, network: "testnet" };
    expect(purchaseButtonLabel(0.5, mode)).toBe("Claim free (test mode)");
    expect(purchaseNote(mode)).toContain("no ALGO");
  });

  it("names the chain the ALGO is on", () => {
    expect(purchaseButtonLabel(0.5, { free: false, network: "localnet" })).toBe("Buy for 0.5 LocalNet ALGO");
    expect(purchaseButtonLabel(0.5, { free: false, network: "testnet" })).toBe("Buy for 0.5 TestNet ALGO");
  });

  it("warns when the money is real", () => {
    expect(purchaseNote({ free: false, network: "mainnet" })).toContain("Real ALGO");
  });
});

describe("networkName", () => {
  it("names the network the server is really on", () => {
    expect(networkName("localnet")).toBe("LocalNet");
    expect(networkName("testnet")).toBe("TestNet");
    expect(networkName("mainnet")).toBe("MainNet");
    expect(networkName(undefined)).toBe("TestNet");
  });
});
