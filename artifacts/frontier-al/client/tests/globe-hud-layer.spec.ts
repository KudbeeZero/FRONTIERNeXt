import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The globe fills the screen and the desktop side panels sit on top of it, so
// globe controls must live in a layer inset from the panels or they are covered.
// Source check: the node test environment cannot lay out the page.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const globe = read("../src/components/game/PlanetGlobe.tsx");
const layout = read("../src/components/game/GameLayout.tsx");

describe("globe controls stay clear of the desktop panels", () => {
  it("renders the controls inside the inset layer", () => {
    const start = globe.indexOf('data-testid="globe-hud-layer"');
    const end = globe.indexOf("{/* end globe-hud-layer */}");
    expect(start).toBeGreaterThan(-1);
    const layer = globe.slice(start, end);
    for (const control of ["<GlobeHUD", "<GlobeCompass", "<PlayerLegend", "<GlobeColorSettings"]) {
      expect(layer).toContain(control);
    }
  });

  it("insets the layer by the width of the side panels", () => {
    expect(layout).toContain("w-60 lg:w-72"); // left panel
    // The left side is inset only while its panel is open; the slim menu on the right is always there.
    expect(layout).toContain('panels.left && "md:left-60 lg:left-72"');
    expect(layout).toContain('"md:right-[4.75rem]"');
    expect(read("../src/components/game/destination/NavDock.tsx")).toContain("w-[4.75rem]");
  });

  it("keeps orbital event notices out from under the menu", () => {
    expect(layout).toContain("md:right-[5.5rem]");
  });
});
