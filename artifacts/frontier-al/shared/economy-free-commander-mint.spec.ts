/**
 * Owner decision 2026-12-23: Commander mints are free only in explicit LocalNet
 * development with FREE_PURCHASES. TestNet and production keep the ASCEND cost;
 * ambiguous network configuration fails closed.
 */
import { describe, expect, it } from "vitest";
import { computeFreeCommanderMint } from "@shared/economy-config";

const on = { requested: true, economyMode: "testing" as const };

describe("computeFreeCommanderMint", () => {
  it("is free on explicit LocalNet with FREE_PURCHASES", () => {
    expect(computeFreeCommanderMint({ ...on, serverNetwork: "localnet" })).toBe(true);
    expect(computeFreeCommanderMint({ ...on, serverNetwork: " LocalNet ", clientNetwork: "localnet" })).toBe(true);
  });
  it("keeps TestNet and MainNet economics", () => {
    expect(computeFreeCommanderMint({ ...on, serverNetwork: "testnet" })).toBe(false);
    expect(computeFreeCommanderMint({ ...on, serverNetwork: "mainnet" })).toBe(false);
  });
  it("fails closed when the network is missing or ambiguous", () => {
    expect(computeFreeCommanderMint({ ...on, serverNetwork: undefined })).toBe(false);
    expect(computeFreeCommanderMint({ ...on, serverNetwork: "" })).toBe(false);
    expect(computeFreeCommanderMint({ ...on, serverNetwork: "localnet", clientNetwork: "testnet" })).toBe(false);
  });
  it("needs FREE_PURCHASES and the testing economy", () => {
    expect(computeFreeCommanderMint({ requested: false, economyMode: "testing", serverNetwork: "localnet" })).toBe(false);
    expect(computeFreeCommanderMint({ requested: true, economyMode: "production", serverNetwork: "localnet" })).toBe(false);
  });
});
