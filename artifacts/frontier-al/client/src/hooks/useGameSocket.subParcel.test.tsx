// Another player's purchase, sale or listing reaches this client only as a
// socket message; the cached sub-parcel views must be re-read when it arrives.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

const refresh = vi.fn();
vi.mock("@/lib/subParcelRefresh", () => ({ refreshSubParcelData: (...args: unknown[]) => refresh(...args) }));
vi.mock("@/lib/authToken", () => ({ getAuthToken: () => "test-token", clearAuthToken: () => {} }));

import { queryClient } from "@/lib/queryClient";
import { useGameSocket } from "./useGameSocket";

let socket: FakeSocket;
class FakeSocket {
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  onerror?: () => void;
  constructor() { socket = this; }
  send() {}
  close() {}
}

function Probe() {
  useGameSocket(1);
  return null;
}

const receive = (msg: object) => socket.onmessage?.({ data: JSON.stringify(msg) });

beforeEach(async () => {
  refresh.mockClear();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("window", { location: { protocol: "http:", host: "localhost", hostname: "localhost" }, addEventListener: () => {}, removeEventListener: () => {} });
  await act(async () => { create(createElement(Probe)); });
});

describe("useGameSocket sub-parcel messages", () => {
  it.each([
    "sub_parcel_purchased", "sub_parcel_sold", "sub_parcel_listed", "sub_parcel_listing_cancelled",
    "sub_parcel_upgraded", "sub_parcel_archetype_set", "sub_parcel_battle_resolved",
  ])("re-reads sub-parcel data on %s", (type) => {
    receive({ type });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("ignores unrelated messages", () => {
    receive({ type: "world_event" });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("re-reads on every socket open, since messages sent while away are lost", () => {
    socket.onopen?.();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("useGameSocket trade messages", () => {
  it("re-reads the trade history when an offer is accepted, and after a reconnect", () => {
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    receive({ type: "TRADE_FILLED" });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["/api/trade/history"] });
    spy.mockClear(); socket.onopen?.();
    expect(spy).toHaveBeenCalledWith({ queryKey: ["/api/trade/history"] });
    spy.mockRestore();
  });
});
