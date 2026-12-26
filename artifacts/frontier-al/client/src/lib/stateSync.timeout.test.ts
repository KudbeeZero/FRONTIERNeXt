/** A server that never answers must become an error with a retry, and leaving the page must end the request. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { fetchGameState, resetStateSync } from "./stateSync";

const aborted = (signal?: AbortSignal | null) => new Promise<never>((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));

describe("loading the game state from a server that hangs", () => {
  let signals: (AbortSignal | null | undefined)[];
  beforeEach(() => { vi.useFakeTimers(); resetStateSync(); signals = []; });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const server = (answer: (signal?: AbortSignal | null) => Promise<unknown>) =>
    vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => { signals.push(init?.signal); return answer(init?.signal); });

  it("gives up after 8 seconds without an answer", async () => {
    server(aborted);
    const result = vi.fn(); fetchGameState().then(result, (e) => result(e.message));
    await vi.advanceTimersByTimeAsync(7_900); expect(result).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200); expect(result).toHaveBeenCalledWith(expect.stringMatching(/did not answer/));
  });

  it("lets a slow download take longer than that, but not for ever", async () => {
    server(async (signal) => ({ ok: true, json: () => aborted(signal) }));
    const result = vi.fn(); fetchGameState().then(result, (e) => result(e.message));
    await vi.advanceTimersByTimeAsync(44_000); expect(result).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000); expect(result).toHaveBeenCalledTimes(1);
  });

  it("works again on a retry, and leaves no timer that could end a finished request", async () => {
    server(aborted);
    const first = fetchGameState().catch(() => "failed"); await vi.advanceTimersByTimeAsync(8_100); expect(await first).toBe("failed");
    server(async () => ({ ok: true, json: async () => ({ parcels: [], players: [] }) }));
    await expect(fetchGameState()).resolves.toEqual({ parcels: [], players: [] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends the request when the last page that uses it goes away", async () => {
    server(aborted);
    const client = new QueryClient();
    const leave = new QueryObserver(client, { queryKey: ["s"], queryFn: fetchGameState, retry: false }).subscribe(() => {});
    await vi.advanceTimersByTimeAsync(10);
    expect(signals[0]?.aborted).toBe(false);
    leave();
    expect(signals[0]?.aborted).toBe(true);
    client.clear();
  });
});
