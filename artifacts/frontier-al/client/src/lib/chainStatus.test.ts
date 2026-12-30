// The way a purchase is paid was read once. If that one request failed, the page kept its first guess for the whole visit.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/lib/algorand", () => ({ fetchBlockchainStatus: m.fetch }));
import { onChainStatus } from "./chainStatus";

beforeEach(() => { vi.useFakeTimers(); m.fetch.mockReset(); });
afterEach(() => vi.useRealTimers());

it("asks again until the server has really answered, and then stops", async () => {
  m.fetch.mockResolvedValueOnce({ ready: false, adminAddress: null }).mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ready: true, network: "localnet", atomicPurchase: true });
  const got = vi.fn(); onChainStatus(got);
  await vi.advanceTimersByTimeAsync(0); expect(got).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(11_000); expect(got).toHaveBeenCalledTimes(1);
  expect(got).toHaveBeenCalledWith(expect.objectContaining({ atomicPurchase: true }));
  await vi.advanceTimersByTimeAsync(60_000); expect(m.fetch).toHaveBeenCalledTimes(3);
});
it("stops when nobody waits any more", async () => {
  m.fetch.mockResolvedValue({ ready: false }); const got = vi.fn(), off = onChainStatus(got);
  await vi.advanceTimersByTimeAsync(0); off(); await vi.advanceTimersByTimeAsync(60_000);
  expect(m.fetch).toHaveBeenCalledTimes(1); expect(got).not.toHaveBeenCalled();
});
