import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchContextLoss } from "../src/lib/globe/contextRecovery";

class FakeDoc extends EventTarget {
  visibilityState = "visible";
  show(state: "visible" | "hidden") {
    this.visibilityState = state;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

function setup() {
  const canvas = new EventTarget();
  const doc = new FakeDoc();
  const rebuild = vi.fn();
  const stop = watchContextLoss(canvas, doc, rebuild, 1000);
  const fire = (type: string) => canvas.dispatchEvent(new Event(type, { cancelable: true }));
  return { doc, rebuild, stop, fire };
}

describe("globe WebGL context recovery", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("rebuilds once when the context is not given back", () => {
    const { rebuild, fire } = setup();
    fire("webglcontextlost");
    vi.advanceTimersByTime(999);
    expect(rebuild).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(rebuild).toHaveBeenCalledTimes(1);
  });

  it("leaves a restored context alone", () => {
    const { rebuild, fire } = setup();
    fire("webglcontextlost");
    fire("webglcontextrestored");
    vi.advanceTimersByTime(5000);
    expect(rebuild).not.toHaveBeenCalled();
  });

  it("waits for a hidden tab to be shown again", () => {
    const { doc, rebuild, fire } = setup();
    doc.show("hidden");
    fire("webglcontextlost");
    vi.advanceTimersByTime(5000);
    expect(rebuild).not.toHaveBeenCalled();
    doc.show("visible");
    vi.advanceTimersByTime(1000);
    expect(rebuild).toHaveBeenCalledTimes(1);
  });

  it("does nothing after it is stopped", () => {
    const { rebuild, stop, fire } = setup();
    fire("webglcontextlost");
    stop();
    vi.advanceTimersByTime(5000);
    expect(rebuild).not.toHaveBeenCalled();
  });
});
