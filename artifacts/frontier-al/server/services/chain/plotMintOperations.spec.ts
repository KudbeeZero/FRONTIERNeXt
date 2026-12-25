/**
 * Durable plot mint operations: the one-live-operation-per-plot rule, and settling an
 * operation whose outcome is unknown by transaction id (never by indexer freshness).
 */
import { describe, it, expect, vi } from "vitest";
import {
  createMemoryMintOperationStore,
  resolveLiveOperation,
  type MintOperation,
  type MintOperationStore,
} from "./plotMintOperations";

const NOW = 1_000_000;

async function started(store: MintOperationStore, plotId = 1): Promise<MintOperation> {
  const r = await store.begin(plotId, NOW);
  if (r.kind !== "started") throw new Error("expected a started operation");
  return r.op;
}

function deps(store: MintOperationStore, over: Partial<Parameters<typeof resolveLiveOperation>[1]> = {}) {
  return {
    store,
    inspectTransaction: vi.fn().mockResolvedValue("pending"),
    resolveAssetId: vi.fn().mockResolvedValue(null),
    now: () => NOW + 60_000,
    ...over,
  } as Parameters<typeof resolveLiveOperation>[1];
}

describe("memory store: one live operation per plot", () => {
  it("allows only one live operation for a plot", async () => {
    const store = createMemoryMintOperationStore();
    await started(store, 7);
    const second = await store.begin(7, NOW);
    expect(second.kind).toBe("busy");
  });

  it("allows operations on different plots", async () => {
    const store = createMemoryMintOperationStore();
    await started(store, 7);
    await expect(store.begin(8, NOW)).resolves.toMatchObject({ kind: "started" });
  });

  it("frees the slot when an operation is abandoned, and not when it is confirmed", async () => {
    const store = createMemoryMintOperationStore();
    const a = await started(store, 7);
    await store.abandon(a.id, "never sent", NOW);
    const b = await store.begin(7, NOW);
    expect(b.kind).toBe("started");
    await store.recordConfirmed((b as { op: MintOperation }).op.id, { assetId: 99 }, NOW);
    expect((await store.begin(7, NOW)).kind).toBe("busy");
  });
});

describe("resolveLiveOperation", () => {
  it("a confirmed operation with an asset id means the plot has its ASA: do not mint", async () => {
    const store = createMemoryMintOperationStore();
    const op = await started(store);
    await store.recordSubmitted(op.id, { txId: "T", firstValid: 10, lastValid: 20 }, NOW);
    await store.recordConfirmed(op.id, { assetId: 555, holder: "ADMIN" }, NOW);
    const live = (await store.findLive(1))!;
    await expect(resolveLiveOperation(live, deps(store))).resolves.toEqual({ kind: "exists", assetId: 555, holder: "ADMIN" });
  });

  it("a submitted operation the chain confirms is recorded, even when the indexer has not caught up", async () => {
    const store = createMemoryMintOperationStore();
    const op = await started(store);
    await store.recordSubmitted(op.id, { txId: "T", firstValid: 10, lastValid: 20 }, NOW);
    const d = deps(store, { inspectTransaction: vi.fn().mockResolvedValue("confirmed"), resolveAssetId: vi.fn().mockResolvedValue(4242) });
    await expect(resolveLiveOperation((await store.findLive(1))!, d)).resolves.toMatchObject({ kind: "exists", assetId: 4242 });
    expect((await store.findLive(1))!.phase).toBe("confirmed");
  });

  it("a confirmed transaction whose asset id cannot be read yet waits; it never allows a second mint", async () => {
    const store = createMemoryMintOperationStore();
    const op = await started(store);
    await store.recordSubmitted(op.id, { txId: "T", firstValid: 10, lastValid: 20 }, NOW);
    const d = deps(store, { inspectTransaction: vi.fn().mockResolvedValue("confirmed"), resolveAssetId: vi.fn().mockResolvedValue(null) });
    const decision = await resolveLiveOperation((await store.findLive(1))!, d);
    expect(decision.kind).toBe("wait");
    expect((await store.findLive(1))!.phase).toBe("confirmed");
    expect((await store.begin(1, NOW)).kind).toBe("busy");
  });

  it("a submitted operation still inside its validity window waits", async () => {
    const store = createMemoryMintOperationStore();
    const op = await started(store);
    await store.recordSubmitted(op.id, { txId: "T", firstValid: 10, lastValid: 20 }, NOW);
    await expect(resolveLiveOperation((await store.findLive(1))!, deps(store))).resolves.toMatchObject({ kind: "wait" });
  });

  it("a submitted operation that expired unconfirmed is abandoned, and minting may proceed", async () => {
    const store = createMemoryMintOperationStore();
    const op = await started(store);
    await store.recordSubmitted(op.id, { txId: "T", firstValid: 10, lastValid: 20 }, NOW);
    const d = deps(store, { inspectTransaction: vi.fn().mockResolvedValue("expired") });
    await expect(resolveLiveOperation((await store.findLive(1))!, d)).resolves.toEqual({ kind: "proceed" });
    expect(await store.findLive(1)).toBeNull();
  });

  it("a fresh reservation is another mint in progress: wait", async () => {
    const store = createMemoryMintOperationStore();
    await started(store);
    const decision = await resolveLiveOperation((await store.findLive(1))!, deps(store, { now: () => NOW + 1_000 }));
    expect(decision.kind).toBe("wait");
  });

  it("a reservation that never submitted for ten minutes is abandoned: nothing was sent", async () => {
    const store = createMemoryMintOperationStore();
    await started(store);
    const decision = await resolveLiveOperation((await store.findLive(1))!, deps(store, { now: () => NOW + 11 * 60_000 }));
    expect(decision).toEqual({ kind: "proceed" });
    expect(await store.findLive(1)).toBeNull();
  });

  it("a submitted operation with no recorded window waits for a person; it is never guessed", async () => {
    const store = createMemoryMintOperationStore();
    const op = await started(store);
    // Corrupt record: marked submitted without a window.
    await store.recordSubmitted(op.id, { txId: "T", firstValid: Number.NaN, lastValid: Number.NaN }, NOW);
    const decision = await resolveLiveOperation((await store.findLive(1))!, deps(store));
    expect(decision.kind).toBe("wait");
  });

  it("lets a chain inspection error propagate, so the caller holds the outcome as unknown", async () => {
    const store = createMemoryMintOperationStore();
    const op = await started(store);
    await store.recordSubmitted(op.id, { txId: "T", firstValid: 10, lastValid: 20 }, NOW);
    const d = deps(store, { inspectTransaction: vi.fn().mockRejectedValue(new Error("algod down")) });
    await expect(resolveLiveOperation((await store.findLive(1))!, d)).rejects.toThrow("algod down");
  });
});
