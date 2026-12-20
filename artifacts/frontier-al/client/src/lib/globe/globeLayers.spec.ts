// The plot tiles ignore depth and are painted over whatever was drawn before
// them, so buildings have to be drawn after the last tile layer to be seen.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BASE_RENDER_ORDER } from "./globeConstants";

const tiles = readFileSync(new URL("../../components/game/globe/GlobeParcels.tsx", import.meta.url), "utf8");

describe("globe layers", () => {
  it("draws buildings after every plot tile layer", () => {
    const tileOrders = [...tiles.matchAll(/renderOrder=\{(\d+)\}/g)].map((m) => Number(m[1]));
    expect(tileOrders.length).toBeGreaterThan(0);
    expect(BASE_RENDER_ORDER).toBeGreaterThan(Math.max(...tileOrders));
  });

  it("draws no plot tile before the plots are placed", () => {
    // An unplaced instance is a 1x1 square at the planet's centre.
    const main = tiles.slice(0, tiles.indexOf("export function SubParcelOverlay"));
    const meshes = main.match(/<instancedMesh [^>]*>/g) ?? [];
    expect(meshes).toHaveLength(2);
    for (const mesh of meshes) expect(mesh).toContain("visible={placed}");
  });
});
