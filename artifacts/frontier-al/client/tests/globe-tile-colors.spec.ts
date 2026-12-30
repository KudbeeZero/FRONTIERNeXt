import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { UNOWNED_FILL_SCALE } from "../src/lib/globe/globeConstants";
import { terrainFragment } from "../src/lib/globe/terrainShader";

// The plot tiles are instanced planeGeometry coloured with setColorAt(). A plane
// has no `color` attribute, so `vertexColors` multiplies every tile by black.
// Source check: the node test environment has no WebGL to read pixels from.
const source = readFileSync(
  new URL("../src/components/game/globe/GlobeParcels.tsx", import.meta.url),
  "utf8",
);

describe("globe plot tile colours", () => {
  it("does not enable vertexColors on the plot tiles", () => {
    expect(source).toContain("setColorAt");
    expect(source).not.toMatch(/^\s*vertexColors\b/m);
  });
});

describe("globe planet art stays visible", () => {
  it.each([["from orbit", false], ["close up", true]])("converts the sRGB texture back for output, %s", (_, closeUp) => {
    const shader = terrainFragment(closeUp);
    expect(shader.lastIndexOf("#include <colorspace_fragment>")).toBeGreaterThan(shader.lastIndexOf("gl_FragColor ="));
    expect(shader.lastIndexOf("#include <colorspace_fragment>")).toBeGreaterThan(shader.lastIndexOf("#endif"));
    expect(shader).toContain("gl_FragColor =");
  });

  it("draws unclaimed plots smaller than claimed ones", () => {
    expect(UNOWNED_FILL_SCALE).toBeLessThan(0.5);
    expect(source).toContain("isOwned ? 1.0 : UNOWNED_FILL_SCALE");
  });
});
