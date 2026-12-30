// A balance that could not be read is unknown, not zero, and is asked for again.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followBalance } from "./followBalance";

beforeEach(() => vi.useFakeTimers()); afterEach(() => vi.useRealTimers());
describe("followBalance", () => {
  it("says unknown while it cannot be read, then the real amount, then stops asking", async () => {
    const get = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(1000), seen: (number | null)[] = [];
    followBalance(get, (b) => seen.push(b));
    await vi.advanceTimersByTimeAsync(0); expect(seen).toEqual([null]);
    await vi.advanceTimersByTimeAsync(5_000); expect(seen).toEqual([null, 1000]);
    await vi.advanceTimersByTimeAsync(60_000); expect(get).toHaveBeenCalledTimes(2);
  });
  it("says nothing more once stopped", async () => {
    const get = vi.fn().mockResolvedValue(null), seen: (number | null)[] = [];
    const stop = followBalance(get, (b) => seen.push(b)); await vi.advanceTimersByTimeAsync(0); stop();
    await vi.advanceTimersByTimeAsync(30_000); expect(get).toHaveBeenCalledTimes(1); expect(seen).toEqual([null]);
  });
});
