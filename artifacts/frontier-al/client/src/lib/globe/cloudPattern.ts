/**
 * The cloud pattern of the planet: noise sampled on the sphere itself, so there is no seam or pinching at the poles.
 * It is made once per visit, a few rows at a time, so the page never stops for it.
 */
import { ramp } from "./lod";

export const CLOUD_WIDTH = 512;
export const CLOUD_HEIGHT = 256;
const OCTAVES = [0, 1, 2, 3].map((o) => ({ amplitude: 0.55 * 0.5 ** o, frequency: [3, 3 * 2.1, 3 * 2.1 * 2.1, 3 * 2.1 * 2.1 * 2.1][o] }));

const hash = (x: number, y: number, z: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Neighbouring pixels share their corners, so each corner is worked out once and remembered. */
function lattice(frequency: number) {
  const rx = Math.ceil(frequency) + 1, ry = Math.ceil(frequency * 1.8) + 1, nx = 2 * rx + 1, ny = 2 * ry + 1;
  const table = new Float64Array(nx * ny * nx).fill(-1);
  const at = (x: number, y: number, z: number) => {
    const i = ((z + rx) * ny + (y + ry)) * nx + (x + rx);
    return table[i] >= 0 ? table[i] : (table[i] = hash(x, y, z));
  };
  return (x: number, y: number, z: number): number => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = ease(x - ix), fy = ease(y - iy);
    const near = mix(mix(at(ix, iy, iz), at(ix + 1, iy, iz), fx), mix(at(ix, iy + 1, iz), at(ix + 1, iy + 1, iz), fx), fy);
    const far = mix(mix(at(ix, iy, iz + 1), at(ix + 1, iy, iz + 1), fx), mix(at(ix, iy + 1, iz + 1), at(ix + 1, iy + 1, iz + 1), fx), fy);
    return mix(near, far, ease(z - iz));
  };
}

/** White pixels whose transparency is the cloud. Yields after each row. */
export function* cloudRows(): Generator<void, Uint8Array<ArrayBuffer>> {
  const data = new Uint8Array(CLOUD_WIDTH * CLOUD_HEIGHT * 4).fill(255), noise = OCTAVES.map((o) => lattice(o.frequency));
  for (let j = 0; j < CLOUD_HEIGHT; j++) {
    const phi = (j / CLOUD_HEIGHT) * Math.PI, ring = Math.sin(phi), y = Math.cos(phi);
    for (let i = 0; i < CLOUD_WIDTH; i++) {
      const theta = (i / CLOUD_WIDTH) * Math.PI * 2, x = ring * Math.cos(theta), z = ring * Math.sin(theta);
      let v = 0;
      for (let o = 0; o < OCTAVES.length; o++) { const { amplitude, frequency } = OCTAVES[o]; v += amplitude * noise[o](x * frequency, y * frequency * 1.8, z * frequency); }
      data[(j * CLOUD_WIDTH + i) * 4 + 3] = Math.round(255 * ramp(0.52, 0.78, v));
    }
    yield;
  }
  return data;
}

let made: Promise<Uint8Array<ArrayBuffer>> | null = null;
/** The pattern, made in slices of a few milliseconds the first time it is asked for. */
export function cloudPattern(sliceMs = 6): Promise<Uint8Array<ArrayBuffer>> {
  return (made ??= new Promise((resolve) => {
    const rows = cloudRows();
    const slice = () => {
      const until = performance.now() + sliceMs;
      do { const r = rows.next(); if (r.done) return resolve(r.value); } while (performance.now() < until);
      setTimeout(slice, 0);
    };
    setTimeout(slice, 0);
  }));
}
