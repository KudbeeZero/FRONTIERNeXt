import { expect, it } from "vitest";
import { CLOUD_HEIGHT, CLOUD_WIDTH, cloudPattern, cloudRows } from "./cloudPattern";
import { ramp } from "./lod";

/** The pattern as it was first written, corner by corner. */
const hash = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), ease = (t: number) => t * t * (3 - 2 * t), mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const fx = ease(x - ix), fy = ease(y - iy), fz = ease(z - iz);
  const plane = (dz: number) => mix(mix(hash(ix, iy, iz + dz), hash(ix + 1, iy, iz + dz), fx), mix(hash(ix, iy + 1, iz + dz), hash(ix + 1, iy + 1, iz + dz), fx), fy);
  return mix(plane(0), plane(1), fz);
}
function first(i: number, j: number): number {
  const phi = (j / CLOUD_HEIGHT) * Math.PI, theta = (i / CLOUD_WIDTH) * Math.PI * 2, x = Math.sin(phi) * Math.cos(theta), y = Math.cos(phi), z = Math.sin(phi) * Math.sin(theta);
  let v = 0, amplitude = 0.55, frequency = 3;
  for (let o = 0; o < 4; o++) { v += amplitude * noise(x * frequency, y * frequency * 1.8, z * frequency); amplitude *= 0.5; frequency *= 2.1; }
  return Math.round(255 * ramp(0.52, 0.78, v));
}

it("draws exactly the clouds it always drew", () => {
  const rows = cloudRows(); let step = rows.next(); while (!step.done) step = rows.next();
  const data = step.value as Uint8Array; let cloudy = 0;
  for (let j = 0; j < CLOUD_HEIGHT; j += 5) for (let i = 0; i < CLOUD_WIDTH; i += 3) { const at = (j * CLOUD_WIDTH + i) * 4; if (data[at] !== 255 || data[at + 3] !== first(i, j)) expect([i, j, data[at + 3]]).toEqual([i, j, first(i, j)]); if (data[at + 3]) cloudy++; }
  expect(cloudy).toBeGreaterThan(100);
});
it("is made once, however often the planet is opened", () => { expect(cloudPattern()).toBe(cloudPattern()); });
