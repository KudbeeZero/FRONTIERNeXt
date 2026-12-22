import { afterEach, describe, expect, it } from "vitest";
import { territoryUi } from "./territoryUi";

afterEach(() => territoryUi.closeBase());

describe("territory windows", () => {
  it("opens a base at a named section, closing the terminal", () => {
    territoryUi.openTerminal();
    territoryUi.openBase("p1", "defenses");
    expect(territoryUi.get().base).toMatchObject({ parcelId: "p1", section: "defenses" });
    expect(territoryUi.get().terminal).toBe(false);
  });

  it("opens the player's first base at their stores", () => {
    territoryUi.openBase(null, "resources");
    expect(territoryUi.get().base).toMatchObject({ parcelId: null, section: "resources" });
  });

  it("opens a base at the top when no section is named", () => {
    territoryUi.openBase("p2");
    expect(territoryUi.get().base).toMatchObject({ parcelId: "p2", section: null });
  });

  it("numbers every request, so asking for the same section again scrolls and highlights again", () => {
    territoryUi.openBase("p1", "defenses");
    const first = territoryUi.get().base!.request;
    territoryUi.openBase("p1", "defenses");
    expect(territoryUi.get().base!.request).toBeGreaterThan(first);
  });
});
