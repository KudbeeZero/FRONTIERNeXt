/**
 * server/services/chain/commanderMint.spec.ts
 *
 * Focused regression tests for the Commander NFT mint idempotency helpers
 * added to fix the "Mint Failed — Tap Retry" production defect:
 *   - `decideCommanderRetry`: idempotent retry decision (no duplicate ASA,
 *     no parallel in-flight retry).
 *   - `withCommanderMintLock`: single-flight lock so concurrent retries share
 *     ONE chain mint instead of minting duplicate ASAs.
 *
 * No chain interaction — client is stubbed, no network, no real keys.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./client", () => ({
  getAlgodClient: () => { throw new Error("algod must not be used by these tests"); },
  getAdminAccount: () => ({ addr: { toString: () => "ADMIN" }, sk: new Uint8Array() }),
  getAdminAddress: () => "ADMIN",
  getNetwork: () => "testnet",
  getIndexerClient: () => { throw new Error("indexer must not be used by these tests"); },
}));

import {
  COMMANDER_MINT_STALE_MS,
  commanderMintStatusFromIdempotency,
  decideCommanderRetry,
  isCommanderMintInFlight,
  withCommanderMintLock,
} from "./commander";

describe("decideCommanderRetry", () => {
  it("returns already_minted when the NFT row already has an assetId", () => {
    const d = decideCommanderRetry({ existingNftAssetId: 123, idempotencyStatus: null, idempotencyAssetId: null });
    expect(d).toEqual({ kind: "already_minted", assetId: 123 });
  });

  it("returns already_minted when idempotency is confirmed with an assetId (orphaned on-chain mint recovered)", () => {
    const d = decideCommanderRetry({ existingNftAssetId: null, idempotencyStatus: "confirmed", idempotencyAssetId: 456 });
    expect(d).toEqual({ kind: "already_minted", assetId: 456 });
  });

  it("returns already_minting when an idempotency row is still pending (blocks parallel retry)", () => {
    const d = decideCommanderRetry({ existingNftAssetId: null, idempotencyStatus: "pending", idempotencyAssetId: null });
    expect(d).toEqual({ kind: "already_minting" });
  });

  it("returns mint when idempotency is failed and no NFT row exists", () => {
    const d = decideCommanderRetry({ existingNftAssetId: null, idempotencyStatus: "failed", idempotencyAssetId: null });
    expect(d).toEqual({ kind: "mint" });
  });

  it("returns mint when there is no idempotency row and no NFT row", () => {
    const d = decideCommanderRetry({ existingNftAssetId: null, idempotencyStatus: null, idempotencyAssetId: null });
    expect(d).toEqual({ kind: "mint" });
  });
});

// A restart (or a failed DB write in the failure handler) can leave the mint's
// idempotency row 'pending' with nothing working on it. Before this, every retry
// then answered already_minting and the badge showed "Minting…" forever.
describe("a pending mint that nothing is working on", () => {
  const NOW = 1_800_000_000_000;
  const pending = (ageMs: number, extra: Partial<Parameters<typeof decideCommanderRetry>[0]> = {}) => ({
    existingNftAssetId: null,
    idempotencyStatus: "pending",
    idempotencyAssetId: null,
    idempotencyUpdatedAt: NOW - ageMs,
    now: NOW,
    inFlight: false,
    ...extra,
  });

  it("lets a retry mint once the pending row is stale and nothing in this process is minting", () => {
    const d = decideCommanderRetry(pending(COMMANDER_MINT_STALE_MS + 1));
    expect(d).toEqual({ kind: "mint", afterStalePending: true });
  });

  it("still blocks a retry while the pending row is fresh", () => {
    expect(decideCommanderRetry(pending(60_000))).toEqual({ kind: "already_minting" });
  });

  it("still blocks a retry when the mint is genuinely running here, however old the row", () => {
    expect(decideCommanderRetry(pending(COMMANDER_MINT_STALE_MS * 10, { inFlight: true }))).toEqual({ kind: "already_minting" });
  });

  it("treats a pending row of unknown age as in flight (the old, safe behaviour)", () => {
    const d = decideCommanderRetry({ existingNftAssetId: null, idempotencyStatus: "pending", idempotencyAssetId: null });
    expect(d).toEqual({ kind: "already_minting" });
  });

  it("never re-mints when the NFT already exists, even from a stale pending row", () => {
    const d = decideCommanderRetry(pending(COMMANDER_MINT_STALE_MS * 10, { existingNftAssetId: 99 }));
    expect(d).toEqual({ kind: "already_minted", assetId: 99 });
  });

  it("only treats a stale row as abandoned after several minutes (a mint takes seconds)", () => {
    expect(COMMANDER_MINT_STALE_MS).toBeGreaterThanOrEqual(5 * 60_000);
  });
});

describe("commanderMintStatusFromIdempotency (what the status route shows)", () => {
  const NOW = 1_800_000_000_000;

  it("shows a fresh pending row as minting", () => {
    expect(commanderMintStatusFromIdempotency({ status: "pending", updatedAt: NOW - 1000 }, NOW, false)).toBe("minting");
  });

  it("shows a stale pending row nothing is working on as failed, so Retry Mint appears", () => {
    expect(commanderMintStatusFromIdempotency({ status: "pending", updatedAt: NOW - COMMANDER_MINT_STALE_MS - 1 }, NOW, false)).toBe("failed");
  });

  it("keeps a stale pending row as minting while a mint is running in this process", () => {
    expect(commanderMintStatusFromIdempotency({ status: "pending", updatedAt: NOW - COMMANDER_MINT_STALE_MS * 5 }, NOW, true)).toBe("minting");
  });

  it("shows a failed row as failed and anything else as no status", () => {
    expect(commanderMintStatusFromIdempotency({ status: "failed", updatedAt: NOW }, NOW, false)).toBe("failed");
    expect(commanderMintStatusFromIdempotency({ status: "confirmed", updatedAt: NOW }, NOW, false)).toBeNull();
    expect(commanderMintStatusFromIdempotency(undefined, NOW, false)).toBeNull();
  });
});

describe("isCommanderMintInFlight", () => {
  it("is true only while a mint holds the lock", async () => {
    let release!: () => void;
    const held = withCommanderMintLock("cmd-flight", () => new Promise<void>((resolve) => { release = resolve; }));
    expect(isCommanderMintInFlight("cmd-flight")).toBe(true);
    expect(isCommanderMintInFlight("cmd-other")).toBe(false);
    release();
    await held;
    expect(isCommanderMintInFlight("cmd-flight")).toBe(false);
  });
});

describe("withCommanderMintLock", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("runs the fn exactly once for concurrent callers (single-flight, no duplicate mint)", async () => {
    const fn = vi.fn(async () => "minted-asa-1");
    const [a, b, c] = await Promise.all([
      withCommanderMintLock("cmd-1", fn),
      withCommanderMintLock("cmd-1", fn),
      withCommanderMintLock("cmd-1", fn),
    ]);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(a).toBe("minted-asa-1");
    expect(b).toBe("minted-asa-1");
    expect(c).toBe("minted-asa-1");
  });

  it("releases the lock after success so a later call runs again", async () => {
    const fn = vi.fn(async (n: number) => `run-${n}`);
    await withCommanderMintLock("cmd-2", () => fn(1));
    await withCommanderMintLock("cmd-2", () => fn(2));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("releases the lock after rejection so a later call can retry", async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new Error("chain blip"))
      .mockResolvedValueOnce("recovered");
    await expect(withCommanderMintLock("cmd-3", fn)).rejects.toThrow("chain blip");
    await expect(withCommanderMintLock("cmd-3", fn)).resolves.toBe("recovered");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("separates distinct commanders (different keys mint independently)", async () => {
    const fn = vi.fn(async (id: string) => `asa-${id}`);
    const [a, b] = await Promise.all([
      withCommanderMintLock("cmd-A", () => fn("A")),
      withCommanderMintLock("cmd-B", () => fn("B")),
    ]);
    expect(fn).toHaveBeenCalledTimes(2);
    expect(a).toBe("asa-A");
    expect(b).toBe("asa-B");
  });
});
