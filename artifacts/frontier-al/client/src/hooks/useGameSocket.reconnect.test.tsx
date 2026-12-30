import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";

vi.mock("@/lib/authToken", () => ({ getAuthToken: () => "t", clearAuthToken: () => {}, setAuthToken: () => {} }));
let sockets: { onclose?: (e: { code: number }) => void; onopen?: () => void; close(): void }[], online: (() => void)[];

async function mount() {
  const { useGameSocket } = await import("./useGameSocket");
  const Page = () => { useGameSocket(1); return null; };
  let page!: TestRenderer.ReactTestRenderer;
  await act(async () => { page = TestRenderer.create(<Page />); });
  return page;
}
const drop = async () => { await act(async () => { sockets.at(-1)!.onclose!({ code: 1006 }); }); };

describe("the live connection after an outage", () => {
  beforeEach(() => {
    vi.useFakeTimers(); sockets = []; online = [];
    vi.stubGlobal("window", {
      location: { protocol: "http:", host: "localhost", hostname: "localhost" },
      addEventListener: (kind: string, f: () => void) => { if (kind === "online") online.push(f); },
      removeEventListener: (_: string, f: () => void) => { online = online.filter((x) => x !== f); },
    });
    vi.stubGlobal("WebSocket", class { constructor() { sockets.push(this as never); } close() {} });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("is tried again however long the outage lasts", async () => {
    await mount();
    for (let i = 0; i < 30; i++) { await drop(); await act(async () => { await vi.advanceTimersByTimeAsync(60_000); }); }
    expect(sockets).toHaveLength(31);
  });
  it("does not hammer a server that is down", async () => {
    await mount();
    for (let i = 0; i < 8; i++) { await drop(); await act(async () => { await vi.advanceTimersByTimeAsync(3_000); }); }
    expect(sockets.length).toBeLessThan(6);
  });
  it("is back at once when the network returns", async () => {
    await mount();
    for (let i = 0; i < 6; i++) { await drop(); await act(async () => { await vi.advanceTimersByTimeAsync(60_000); }); }
    await drop();
    const before = sockets.length;
    await act(async () => { online.forEach((f) => f()); });
    expect(sockets).toHaveLength(before + 1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(sockets).toHaveLength(before + 1);
  });
  it("stops with the page", async () => {
    const page = await mount();
    await drop();
    await act(async () => { page.unmount(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(sockets).toHaveLength(1);
    expect(online).toHaveLength(0);
  });
});
