import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntroCinematic } from "./IntroCinematic";

// The intro reads and writes window.localStorage. The node test environment has no window,
// so install a minimal one; without it the intro treats itself as already seen.
function installWindow() {
  const store = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  g.window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
    dispatchEvent: () => true,
  };
  g.requestAnimationFrame = () => 0;
  g.cancelAnimationFrame = () => {};
}

function uninstallWindow() {
  const g = globalThis as Record<string, unknown>;
  delete g.window;
  delete g.requestAnimationFrame;
  delete g.cancelAnimationFrame;
}

describe("IntroCinematic (audit C1)", () => {
  beforeEach(installWindow);
  afterEach(uninstallWindow);

  it("a click anywhere on the intro ends it, so a player's click is never swallowed while it plays", () => {
    let r!: ReactTestRenderer;
    act(() => { r = create(createElement(IntroCinematic)); });
    expect(JSON.stringify(r.toJSON())).toContain("AI BATTLE TEST");

    const layer = r.root.findAll((n) => n.props.style?.zIndex === 300)[0];
    expect(typeof layer.props.onClick).toBe("function");
    act(() => { layer.props.onClick({}); });
    expect(r.toJSON()).toBeNull();
  });

  it("the Skip button still ends the intro", () => {
    let r!: ReactTestRenderer;
    act(() => { r = create(createElement(IntroCinematic)); });
    const skip = r.root.findAll((n) => n.type === "button")[0];
    act(() => { skip.props.onClick({}); });
    expect(r.toJSON()).toBeNull();
  });
});
