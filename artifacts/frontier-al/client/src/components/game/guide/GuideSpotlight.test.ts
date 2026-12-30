import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revealTarget } from "./GuideSpotlight";

let present: Record<string, () => void>;
beforeEach(() => {
  vi.useFakeTimers(); present = {};
  vi.stubGlobal("document", { querySelector: (q: string) => { const f = present[q.slice(14, -2)]; return f ? { scrollIntoView: f } : null; } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("bringing a guide target into view", () => {
  const targets = ["construction-progress", "button-build-mine", "hud-base"];
  it("uses the build button when nothing is under construction, also when the window opens late (LIVE-001)", () => {
    const menu = vi.fn(), build = vi.fn();
    present["hud-base"] = menu;
    revealTarget(targets, false);
    vi.advanceTimersByTime(400);
    present["button-build-mine"] = build;
    vi.advanceTimersByTime(400);
    expect(build).toHaveBeenCalledTimes(1);
    expect(menu).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5_000);
    expect(build).toHaveBeenCalledTimes(1);
  });
  it("prefers the deepest one", () => {
    const deep = vi.fn(), build = vi.fn();
    present["construction-progress"] = deep; present["button-build-mine"] = build;
    revealTarget(targets, false); vi.advanceTimersByTime(100);
    expect([deep.mock.calls.length, build.mock.calls.length]).toEqual([1, 0]);
  });
});
