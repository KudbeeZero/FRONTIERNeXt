import { describe, it, expect } from "vitest";
import algosdk from "algosdk";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isChainAddress } from "./chainAddress";

describe("isChainAddress", () => {
  it("accepts a real Algorand address", () => {
    expect(isChainAddress(algosdk.generateAccount().addr.toString())).toBe(true);
  });
  it("rejects the wallet-free dev identity and empty values", () => {
    expect(isChainAddress("DEV-TEST-COMMANDER")).toBe(false);
    expect(isChainAddress("")).toBe(false);
    expect(isChainAddress(null)).toBe(false);
    expect(isChainAddress(undefined)).toBe(false);
  });
});

describe("chain action logging", () => {
  it("is only armed for a real Algorand address (no chain log attempts for wallet-free sessions)", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(path.resolve(here, "../hooks/useBlockchainActions.ts"), "utf8");
    expect(src).toMatch(/const canLogToChain = isReady && isChainAddress\(address\)/);
    expect(src).not.toMatch(/if \(isReady && address\) \{/);
    expect(src).toMatch(/if \(!address \|\| !canLogToChain\) return;\s*registerTxnQueueAddress\(address\)/);
  });
});
