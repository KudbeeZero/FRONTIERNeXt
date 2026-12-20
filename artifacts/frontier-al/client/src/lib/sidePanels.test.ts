import { describe, expect, it } from "vitest";
import { initialPanels, readPanels, savePanels } from "./sidePanels";

describe("side panels", () => {
  it("start closed on a tablet and open on a desktop", () => {
    expect(initialPanels(820, null)).toEqual({ left: false, right: false });
    expect(initialPanels(1400, null)).toEqual({ left: true, right: true });
  });

  it("remember the player's choice and ignore damaged storage", () => {
    expect(initialPanels(820, '{"left":true}')).toEqual({ left: true, right: false });
    expect(initialPanels(1400, "not json")).toEqual({ left: true, right: true });
  });

  it("work where there is no window, as in server rendering", () => {
    expect(readPanels()).toEqual({ left: true, right: true });
    expect(() => savePanels({ left: false, right: true })).not.toThrow();
  });
});
