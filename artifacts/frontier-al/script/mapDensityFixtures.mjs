// Pilot 02 fixtures: seeded synthetic bases that obey the game's build rule (HQ first, no building above its level).
// node fixtures.mjs            prints the pinned hashes      import { basesFixture } from "./fixtures.mjs"
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
export const T0 = 1_798_761_600_000, SEED = 20261225, SIZES = [15, 500, 2000, 5000];
const BIOMES = ["forest", "desert", "mountain", "plains", "water", "tundra", "volcanic", "swamp"];
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const uuid = (kind, i) => `0000000${kind}-0000-4000-8000-${String(i).padStart(12, "0")}`;
/** The same n always gives the same rows. One base in ten is building; its timer ends 0 to 240 s after T0. */
export function basesFixture(n) {
  const r = rng(SEED + n), int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  return Array.from({ length: n }, (_, i) => {
    const hq = int(1, 3), upTo = () => int(0, hq);
    const buildings = { headquarters: hq, mine: upTo(), power_plant: upTo(), farm: upTo(), warehouse: upTo(), research_facility: upTo() };
    const open = ["mine", "power_plant", "farm", "warehouse", "research_facility"].filter((b) => buildings[b] < hq);
    const type = i % 10 === 0 && open.length ? open[int(0, open.length - 1)] : null;
    const cap = 100 + 200 * hq + 400 * buildings.warehouse;
    return {
      parcelId: uuid(1, i), plotId: i + 1, biome: BIOMES[int(0, 7)], richness: int(20, 100), lat: Math.round(r() * 17000 - 8500) / 100, lng: Math.round(r() * 36000 - 18000) / 100,
      ownerId: uuid(2, i % Math.max(1, Math.ceil(n / 20))), buildings,
      construction: type ? { type, level: buildings[type] + 1, startedAt: T0 - 1000, completesAt: T0 + int(0, 240) * 1000 } : null,
      stock: { iron: int(0, cap), fuel: int(0, cap), crystal: int(0, cap), food: int(0, cap), research: int(0, cap) }, accruedAt: T0 - int(0, 24) * 3_600_000, rewardProgress: 0,
    };
  });
}
export const fixtureHash = (n) => createHash("sha256").update(JSON.stringify(basesFixture(n))).digest("hex");
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) for (const n of SIZES) {
  const f = basesFixture(n), bad = f.filter((b) => Object.entries(b.buildings).some(([k, v]) => k !== "headquarters" && v > b.buildings.headquarters) || (b.construction && b.construction.level > b.buildings.headquarters));
  console.log(`${fixtureHash(n)}  ${n} bases, ${f.filter((b) => b.construction).length} building, ${bad.length} rule violations`);
}
