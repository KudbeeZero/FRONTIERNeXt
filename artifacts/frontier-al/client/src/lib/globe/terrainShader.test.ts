import { expect, it } from "vitest";
import { terrainDetailAt, groundDetailAt, regionDetailAt } from "./lod";
import { terrainFragment } from "./terrainShader";
import { GLOBE_RADIUS } from "./globeConstants";

/** What is left once the parts a compiler skips are taken out. */
const compiled = (closeUp: boolean) => {
  const source = terrainFragment(closeUp);
  return source.startsWith("#define CLOSE_UP") ? source : source.replace(/#ifdef CLOSE_UP[\s\S]*?#endif/g, "");
};

it("leaves the long close-up part out of the surface seen from orbit", () => {
  const orbit = compiled(false), close = compiled(true);
  for (const part of ["grain(", "materialPattern(", "land3(", "ground("]) { expect(orbit).not.toContain(part); expect(close).toContain(part); }
  expect(orbit.length).toBeLessThan(close.length / 2);
  // The light, the limb and the colour are the same lines in both.
  const end = (s: string) => s.slice(s.indexOf("vec3 n = normalize(vNormal"));
  expect(end(orbit)).toBe(end(close));
});
it("needs no close-up detail where the game opens, 3.8 radii out", () => {
  expect(GLOBE_RADIUS).toBeGreaterThan(0);
  for (const d of [3.8, 3, 2.4]) expect([terrainDetailAt(d), groundDetailAt(d), regionDetailAt(d)].every((v) => v === 0)).toBe(true);
});
