/**
 * The network a player is told about must be the network the server runs on. The economics route and
 * the transaction toast said "Algorand TestNet" on every network, including LocalNet (gameplay audit
 * 2026-12-25, finding F3).
 */
import { describe, it, expect } from "vitest";
import { algorandNetworkLabel, networkName } from "./networkName";

describe("network name", () => {
  it("names each supported network", () => {
    expect(networkName("localnet")).toBe("LocalNet");
    expect(networkName("testnet")).toBe("TestNet");
    expect(networkName("mainnet")).toBe("MainNet");
  });

  it("defaults to TestNet when the server sets no network, as server/config/environment.ts does", () => {
    expect(networkName(undefined)).toBe("TestNet");
  });

  it("passes an unknown value through rather than claiming a network", () => {
    expect(networkName("betanet")).toBe("betanet");
  });

  it("prefixes Algorand for full labels", () => {
    expect(algorandNetworkLabel("localnet")).toBe("Algorand LocalNet");
    expect(algorandNetworkLabel("mainnet")).toBe("Algorand MainNet");
    expect(algorandNetworkLabel(undefined)).toBe("Algorand TestNet");
  });
});
