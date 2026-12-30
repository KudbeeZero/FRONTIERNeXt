// One failed answer at the start left "TESTNET" in the header of a LocalNet game for the whole visit.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, create } from "react-test-renderer";

const status = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/lib/algorand", () => ({ fetchBlockchainStatus: status.fetch }));

beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); status.fetch.mockReset(); });
afterEach(() => vi.useRealTimers());

describe("useNetworkName", () => {
  it("asks again until the server has said which network this is", async () => {
    status.fetch.mockResolvedValueOnce({ ready: false }).mockResolvedValue({ ready: true, network: "localnet" });
    const { useNetworkName } = await import("./useNetworkName");
    const Show = () => <b>{useNetworkName()}</b>;
    let r!: ReturnType<typeof create>;
    await act(async () => { r = create(<Show />); });
    expect(r.root.findByType("b").children).toEqual(["TestNet"]);
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });
    expect(r.root.findByType("b").children).toEqual(["LocalNet"]);
    const asked = status.fetch.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(status.fetch).toHaveBeenCalledTimes(asked);
    // A later part of the screen starts with the right name.
    let later!: ReturnType<typeof create>;
    await act(async () => { later = create(<Show />); });
    expect(later.root.findByType("b").children).toEqual(["LocalNet"]);
    r.unmount(); later.unmount();
  });
  it("does not call a local game TestNet while the server has not answered", async () => {
    vi.stubEnv("VITE_ALGOD_URL", "http://127.0.0.1:4091");
    status.fetch.mockResolvedValue({ ready: false });
    const { useNetworkName } = await import("./useNetworkName");
    const Show = () => <b>{useNetworkName()}</b>;
    let r!: ReturnType<typeof create>;
    await act(async () => { r = create(<Show />); });
    expect(r.root.findByType("b").children).toEqual(["LocalNet"]);
    r.unmount(); vi.unstubAllEnvs();
  });
});
