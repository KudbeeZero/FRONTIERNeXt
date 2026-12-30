import { describe, it, expect, afterEach, vi } from "vitest";
import { MutationObserver, onlineManager } from "@tanstack/react-query";
import { apiRequest, queryClient } from "./queryClient";

afterEach(() => {
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  queryClient.clear();
});

const settle = () => new Promise((r) => setTimeout(r, 20));

describe("actions while offline", () => {
  it("fail at once and are never sent after reconnecting", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    onlineManager.setOnline(false);
    const action = vi.fn(() => apiRequest("POST", "/api/actions/purchase", { parcelId: "l" }));
    const observer = new MutationObserver(queryClient, { mutationFn: action });
    observer.mutate(undefined).catch(() => {}); // the refusal is read from the result below
    const unsubscribe = observer.subscribe(() => {});
    await settle();
    expect(observer.getCurrentResult().isPaused).toBe(false);
    expect(observer.getCurrentResult().error?.message).toContain("nothing was sent");
    vi.stubGlobal("navigator", { onLine: true });
    onlineManager.setOnline(true);
    await queryClient.resumePausedMutations();
    expect(action).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("says the outcome is unknown when an action's reply never arrives", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(apiRequest("POST", "/api/actions/purchase", {})).rejects.toThrow(/may or may not have gone through/);
  });

  it("leaves reads, forecasts and cancelled requests as they were", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(apiRequest("GET", "/api/game/state")).rejects.toThrow("Failed to fetch");
    await expect(apiRequest("POST", "/api/battle/forecast", {})).rejects.toThrow("Failed to fetch");
    const aborted = new DOMException("aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn(async () => { throw aborted; }));
    await expect(apiRequest("POST", "/api/actions/attack", {})).rejects.toBe(aborted);
    expect(queryClient.getDefaultOptions().queries?.networkMode).toBeUndefined();
  });
});
