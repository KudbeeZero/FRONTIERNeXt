import { describe, expect, it } from "vitest";
import { panelToClose, shouldHandleEscape, type OpenPanels } from "./panelStack";

const none: OpenPanels = { destination: false, plotSheet: false, base: false, terminal: false, fullscreenTab: false };

describe("panelToClose (Escape / back)", () => {
  it("closes the most specific panel first", () => {
    expect(panelToClose({ ...none, plotSheet: true, terminal: true, fullscreenTab: true })).toBe("plotSheet");
    expect(panelToClose({ ...none, base: true, fullscreenTab: true })).toBe("base");
    expect(panelToClose({ ...none, terminal: true, fullscreenTab: true })).toBe("terminal");
    expect(panelToClose({ ...none, fullscreenTab: true })).toBe("fullscreenTab");
  });
  it("leaves an open place before anything underneath it", () => {
    expect(panelToClose({ ...none, destination: true, plotSheet: true, base: true })).toBe("destination");
  });
  it("returns null when only the globe is showing (the globe keeps its own Escape)", () => {
    expect(panelToClose(none)).toBeNull();
  });
});

describe("shouldHandleEscape", () => {
  const ev = (over: Partial<{ key: string; defaultPrevented: boolean; tag: string; editable: boolean }>) => ({
    key: "Escape", defaultPrevented: false, target: { tagName: over.tag ?? "DIV", isContentEditable: !!over.editable }, ...over,
  });
  it("handles a plain Escape", () => expect(shouldHandleEscape(ev({}))).toBe(true));
  it("leaves Escape to dialogs that already handled it", () => expect(shouldHandleEscape(ev({ defaultPrevented: true }))).toBe(false));
  it("leaves Escape to text fields", () => {
    expect(shouldHandleEscape(ev({ tag: "INPUT" }))).toBe(false);
    expect(shouldHandleEscape(ev({ tag: "TEXTAREA" }))).toBe(false);
    expect(shouldHandleEscape(ev({ editable: true }))).toBe(false);
  });
  it("ignores other keys", () => expect(shouldHandleEscape(ev({ key: "Enter" }))).toBe(false));
});
