import { afterEach, describe, expect, it } from "vitest";
import { territoryUi } from "./territoryUi";

afterEach(() => territoryUi.closeBase());

describe("territory windows", () => {
  it("opens a base at a named section, closing the terminal", () => {
    territoryUi.openTerminal();
    territoryUi.openBase("p1", "defenses");
    expect(territoryUi.get().base).toEqual({ parcelId: "p1", section: "defenses" });
    expect(territoryUi.get().terminal).toBe(false);
  });

  it("opens the player's first base at their stores", () => {
    territoryUi.openBase(null, "resources");
    expect(territoryUi.get().base).toEqual({ parcelId: null, section: "resources" });
  });

  it("opens a base at the top when no section is named", () => {
    territoryUi.openBase("p2");
    expect(territoryUi.get().base).toEqual({ parcelId: "p2", section: null });
  });
});
