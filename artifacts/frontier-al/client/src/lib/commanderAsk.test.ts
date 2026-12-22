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
  const m = (id: string, role: string, text = "") => ({ id, role, lines: [text] });
  const sent = (replyIdAtSend: string | null, text: string) => ({ replyIdAtSend, text });

  it("hides a timeout once this question's own message is followed by a Commander reply, however it arrived", () => {
    const log = [m("c1", "commander"), m("p1", "player", "next"), m("c2", "commander")];
    expect(askErrorVisible(new CommanderAskTimeout(), log, sent("c1", "next"))).toBe(false);
  });

  it("keeps the timeout visible when the newer reply answers a different, earlier question", () => {
    // Q1 ("threats") timed out; its answer c2 arrives late. Q2 ("next") was never stored.
    const log = [m("c1", "commander"), m("p1", "player", "threats"), m("c2", "commander")];
    expect(askErrorVisible(new CommanderAskTimeout(), log, sent("c1", "next"))).toBe(true);
  });

  it("keeps the timeout visible while the question has no reply yet", () => {
    const log = [m("c1", "commander"), m("p1", "player", "next")];
    expect(askErrorVisible(new CommanderAskTimeout(), log, sent("c1", "next"))).toBe(true);
  });

  it("does not count a briefing as the answer", () => {
    const log = [m("c1", "commander"), m("p1", "player", "next"), m("b1", "briefing")];
    expect(askErrorVisible(new CommanderAskTimeout(), log, sent("c1", "next"))).toBe(true);
  });

  it("ignores an older identical question asked before this one", () => {
    const log = [m("p0", "player", "next"), m("c1", "commander")];
    expect(askErrorVisible(new CommanderAskTimeout(), log, sent("c1", "next"))).toBe(true);
  });

  it("works for a first question, with no earlier reply", () => {
    const log = [m("p1", "player", "next"), m("c1", "commander")];
    expect(askErrorVisible(new CommanderAskTimeout(), log, sent(null, "next"))).toBe(false);
  });

  it("never hides a real failure such as a rate limit", () => {
    const log = [m("p1", "player", "next"), m("c1", "commander")];
    expect(askErrorVisible(new Error("429: too many questions"), log, sent(null, "next"))).toBe(true);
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
