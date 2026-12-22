import { describe, expect, it, vi, afterEach } from "vitest";
import {
  askErrorVisible, requestCommanderAnswer, refreshAfterTimeout, CommanderAskTimeout, COMMANDER_ASK_TIMEOUT_MS, LATE_ANSWER_REFRESH_MS,
} from "./commanderAsk";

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

describe("a question that timed out may still have been stored", () => {
  it("raises a distinct timeout error whose message says the question may have gone through", async () => {
    vi.useFakeTimers();
    const outcome = requestCommanderAnswer(() => new Promise(() => {}), 100).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(100);
    const error = await outcome;
    expect(error).toBeInstanceOf(CommanderAskTimeout);
    expect((error as Error).message).toMatch(/may still have been received/i);
  });

  it("does not use the timeout error for an ordinary failure", async () => {
    await expect(requestCommanderAnswer(async () => { throw new Error("rate limited"); }, 1000)).rejects.not.toBeInstanceOf(CommanderAskTimeout);
  });

  it("refreshes the history again later, once per delay, so a late stored answer appears", async () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    refreshAfterTimeout(refresh, LATE_ANSWER_REFRESH_MS);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(Math.max(...LATE_ANSWER_REFRESH_MS));
    expect(refresh).toHaveBeenCalledTimes(LATE_ANSWER_REFRESH_MS.length);
  });
});

describe("which ask error the terminal shows", () => {
  const log = (...items: [string, string][]) => items.map(([id, role]) => ({ id, role }));

  it("hides a timeout once a newer Commander reply is in the log, even if it arrived while the ask was pending", () => {
    // c1 was the latest reply when the question was sent; c2 is the late answer (found by a poll).
    expect(askErrorVisible(new CommanderAskTimeout(), log(["c1", "commander"], ["p1", "player"], ["c2", "commander"]), "c1")).toBe(false);
  });

  it("keeps the timeout visible while no newer reply has arrived", () => {
    expect(askErrorVisible(new CommanderAskTimeout(), log(["c1", "commander"], ["p1", "player"]), "c1")).toBe(true);
  });

  it("does not count a briefing as the answer", () => {
    expect(askErrorVisible(new CommanderAskTimeout(), log(["c1", "commander"], ["b1", "briefing"]), "c1")).toBe(true);
  });

  it("never hides a real failure such as a rate limit, whatever arrives later", () => {
    expect(askErrorVisible(new Error("429: too many questions"), log(["c1", "commander"], ["c2", "commander"]), "c1")).toBe(true);
  });

  it("hides a timeout for a first question once any reply arrives", () => {
    expect(askErrorVisible(new CommanderAskTimeout(), log(["p1", "player"], ["c1", "commander"]), null)).toBe(false);
  });
});

describe("late refresh timers", () => {
  it("can be cancelled", async () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    const cancel = refreshAfterTimeout(refresh, [1_000, 2_000]);
    cancel();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(refresh).not.toHaveBeenCalled();
  });
});
