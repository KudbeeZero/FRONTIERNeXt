import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";

let lost = false;
vi.mock("@/hooks/useGameSocket", () => ({ useConnectionLost: () => lost }));
import { ConnectionNotice } from "./ConnectionNotice";

let heard: Record<string, () => void>, online: boolean;
beforeEach(() => {
  vi.useFakeTimers(); heard = {}; online = true; lost = false;
  vi.stubGlobal("navigator", { get onLine() { return online; } });
  vi.stubGlobal("window", { addEventListener: (k: string, f: () => void) => { heard[k] = f; }, removeEventListener: () => {} });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const show = () => { let r!: TestRenderer.ReactTestRenderer; act(() => { r = TestRenderer.create(<ConnectionNotice />); }); return r; };
const said = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON() ?? "");

describe("the notice that the game cannot be reached", () => {
  it("says so at once when the device is offline, and goes away", () => {
    const r = show();
    expect(said(r)).toBe('""');
    online = false; act(() => heard.offline());
    expect(said(r)).toContain("You are offline");
    online = true; act(() => heard.online());
    expect(said(r)).toBe('""');
  });
  it("keeps quiet about a short drop and speaks about a long one", () => {
    lost = true;
    const r = show();
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(said(r)).toBe('""');
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(said(r)).toContain("Reconnecting");
  });
});
