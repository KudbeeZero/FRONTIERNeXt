import { afterEach, describe, expect, it, vi } from "vitest";
import { getAdminAccount, getAdminAddress, getAlgodClient, getIndexerClient } from "./client";
import { shouldInitializeChainClients, shouldRunBackgroundFinancialWorkers } from "./workerPolicy";

afterEach(() => vi.unstubAllEnvs());

describe("local Genesis preview safety", () => {
  it("blocks every Algorand client and admin signer in safe mode", () => {
    vi.stubEnv("FRONTIER_GENESIS_PREVIEW_SAFE_MODE", "true");
    vi.stubEnv("ALGORAND_ADMIN_ADDRESS", "LOCAL_PREVIEW_MUST_NOT_EXPOSE_THIS");
    expect(() => getAlgodClient()).toThrow("chain access disabled for local Genesis preview");
    expect(() => getIndexerClient()).toThrow("chain access disabled for local Genesis preview");
    expect(() => getAdminAccount()).toThrow("chain access disabled for local Genesis preview");
    expect(getAdminAddress()).toBe("");
  });

  it("keeps normal background workers off only when explicit preview safety flags are enabled", () => {
    vi.stubEnv("FRONTIER_GENESIS_PREVIEW_SAFE_MODE", "false");
    vi.stubEnv("FRONTIER_DISABLE_FINANCIAL_WORKERS", "false");
    expect(shouldRunBackgroundFinancialWorkers()).toBe(true);
    vi.stubEnv("FRONTIER_DISABLE_FINANCIAL_WORKERS", "true");
    expect(shouldRunBackgroundFinancialWorkers()).toBe(false);
    vi.stubEnv("FRONTIER_DISABLE_FINANCIAL_WORKERS", "false");
    vi.stubEnv("FRONTIER_GENESIS_PREVIEW_SAFE_MODE", "true");
    expect(shouldRunBackgroundFinancialWorkers()).toBe(false);
  });

  it("skips eager chain client initialization in preview safe mode", () => {
    vi.stubEnv("FRONTIER_GENESIS_PREVIEW_SAFE_MODE", "true");
    expect(shouldInitializeChainClients()).toBe(false);
    vi.stubEnv("FRONTIER_GENESIS_PREVIEW_SAFE_MODE", "false");
    expect(shouldInitializeChainClients()).toBe(true);
  });
});
