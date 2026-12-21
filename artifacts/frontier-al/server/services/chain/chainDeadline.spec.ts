/**
 * Bounded chain requests. A chain call that never returns must not wedge the mint
 * path, the plot lock or the retry worker. A deadline turns "hung" into an unknown
 * outcome (ChainUnverifiedError): held, never counted, never refunded.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { withChainDeadline, CHAIN_CALL_TIMEOUT_MS } from "./chainDeadline";
import { ChainUnverifiedError } from "./chainErrors";

afterEach(() => vi.useRealTimers());

describe("withChainDeadline", () => {
  it("returns the value when the call finishes in time", async () => {
    await expect(withChainDeadline("fast call", async () => 42)).resolves.toBe(42);
  });

  it("passes through the call's own error", async () => {
    await expect(withChainDeadline("failing call", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
  });

  it("rejects a call that never returns with an unverified-outcome error", async () => {
    vi.useFakeTimers();
    const hung = withChainDeadline("hung call", () => new Promise<never>(() => {}));
    const assertion = expect(hung).rejects.toBeInstanceOf(ChainUnverifiedError);
    await vi.advanceTimersByTimeAsync(CHAIN_CALL_TIMEOUT_MS + 1);
    await assertion;
  });

  it("names the call and the limit in the error", async () => {
    vi.useFakeTimers();
    const hung = withChainDeadline("indexer lookup", () => new Promise<never>(() => {}), 1000);
    const assertion = expect(hung).rejects.toThrow(/indexer lookup.*1000/);
    await vi.advanceTimersByTimeAsync(1001);
    await assertion;
  });

  it("clears its timer when the call finishes, so nothing keeps the process alive", async () => {
    vi.useFakeTimers();
    await withChainDeadline("fast call", async () => 1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
