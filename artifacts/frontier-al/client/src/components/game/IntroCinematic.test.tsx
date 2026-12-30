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
    expect(JSON.stringify(r.toJSON())).toContain("A living planet.");

    const layer = r.root.findAll((n) => n.props["data-testid"] === "intro")[0];
    expect(typeof layer.props.onClick).toBe("function");
    act(() => { layer.props.onClick({}); });
    expect(r.toJSON()).toBeNull();
  });

  it("the Skip button still ends the intro", () => {
    let r!: ReactTestRenderer;
    act(() => { r = create(createElement(IntroCinematic)); });
    const skip = r.root.findAll((n) => n.type === "button")[0];
    act(() => { skip.props.onClick({ stopPropagation() {} }); });
    expect(r.toJSON()).toBeNull();
  });
});

describe("IntroCinematic one click (audit C1, owner 2026-12-25): the click that ends the intro also picks the card under it", () => {
  beforeEach(installWindow);
  afterEach(() => { uninstallWindow(); delete (globalThis as Record<string, unknown>).document; });

  /** A stub document: elementFromPoint answers `hit` and records the overlay's pointer-events at that moment. */
  function installDocument(hit: unknown) {
    const seen: string[] = [];
    let overlay: { style: { pointerEvents: string } } | null = null;
    (globalThis as Record<string, unknown>).document = {
      elementFromPoint: (x: number, y: number) => { seen.push(`${x},${y},${overlay?.style.pointerEvents}`); return hit; },
    };
    return { seen, bind: (o: { style: { pointerEvents: string } }) => { overlay = o; } };
  }
  const card = () => { const c = { clicks: 0, click() { c.clicks++; } }; return c; };
  const inside = (target: unknown, selector: string) => ({ closest: (s: string) => (s === selector ? target : null) });

  it("ends the intro and clicks the faction card beneath the pointer, looking through the overlay", () => {
    const c = card();
    const doc = installDocument(inside(c, "button.faction-card"));
    let r!: ReactTestRenderer;
    act(() => { r = create(createElement(IntroCinematic)); });
    const layer = r.root.findAll((n) => n.props["data-testid"] === "intro")[0];
    const overlay = { style: { pointerEvents: "" } };
    doc.bind(overlay);
    act(() => { layer.props.onClick({ clientX: 640, clientY: 410, currentTarget: overlay }); });
    expect(r.toJSON()).toBeNull();
    expect(c.clicks).toBe(1);
    expect(doc.seen).toEqual(["640,410,none"]);
    expect(overlay.style.pointerEvents).toBe("");
  });

  it("a click over anything that is not a faction card only ends the intro", () => {
    const join = card();
    installDocument(inside(join, "button"));
    let r!: ReactTestRenderer;
    act(() => { r = create(createElement(IntroCinematic)); });
    const layer = r.root.findAll((n) => n.props["data-testid"] === "intro")[0];
    act(() => { layer.props.onClick({ clientX: 10, clientY: 10, currentTarget: { style: { pointerEvents: "" } } }); });
    expect(r.toJSON()).toBeNull();
    expect(join.clicks).toBe(0);
  });

  it("Skip only skips: it does not reach the overlay's click-through", () => {
    const c = card();
    installDocument(inside(c, "button.faction-card"));
    let r!: ReactTestRenderer;
    act(() => { r = create(createElement(IntroCinematic)); });
    const skip = r.root.findAll((n) => n.type === "button")[0];
    let stopped = 0;
    act(() => { skip.props.onClick({ stopPropagation: () => { stopped++; } }); });
    expect(r.toJSON()).toBeNull();
    expect(stopped).toBe(1);
    expect(c.clicks).toBe(0);
  });
});
