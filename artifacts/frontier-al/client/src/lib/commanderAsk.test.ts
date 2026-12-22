import { describe, expect, it, vi, afterEach } from "vitest";
import { requestCommanderAnswer, COMMANDER_ASK_TIMEOUT_MS } from "./commanderAsk";

afterEach(() => vi.useRealTimers());

describe("commander question request", () => {
  it("returns the answer when the request succeeds", async () => {
    await expect(requestCommanderAnswer(async () => "answered", 1000)).resolves.toBe("answered");
  });

  it("times out a stalled request, aborting it, with a message the player can act on", async () => {
    vi.useFakeTimers();
    let seen: AbortSignal | undefined;
    const stalled = requestCommanderAnswer((signal) => { seen = signal; return new Promise(() => {}); }, 500);
    const outcome = stalled.catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(500);
    expect(await outcome).toMatch(/took too long to answer/);
    expect(seen?.aborted).toBe(true);
  });

  it("passes a network failure through unchanged, so the player sees the real error", async () => {
    await expect(requestCommanderAnswer(async () => { throw new Error("Failed to fetch"); }, 1000)).rejects.toThrow("Failed to fetch");
  });

  it("clears its timer after success, so no stale abort fires later", async () => {
    vi.useFakeTimers();
    const seen: AbortSignal[] = [];
    await requestCommanderAnswer(async (signal) => { seen.push(signal); return "ok"; }, 500);
    await vi.advanceTimersByTimeAsync(1000);
    expect(seen[0].aborted).toBe(false);
  });

  it("has a bounded default timeout", () => {
    expect(COMMANDER_ASK_TIMEOUT_MS).toBeGreaterThan(0);
    expect(COMMANDER_ASK_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
  });
});
