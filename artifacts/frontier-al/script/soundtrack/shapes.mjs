// The outline of every piece of music, measured from the finished files, for the soundtrack page. node script/soundtrack/shapes.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const dir = new URL("../../client/public/audio/", import.meta.url), BARS = 140, HZ = 8000;
const { entries } = JSON.parse(readFileSync(new URL("audio-manifest.json", dir), "utf8")), out = {};
for (const e of entries.filter((x) => x.kind === "music")) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-ac", "1", "-ar", String(HZ), "-f", "s16le", "pipe:1"], { input: readFileSync(new URL(e.file, dir)), maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${e.id}: ${r.stderr}`);
  const n = r.stdout.length >> 1, size = Math.floor(n / BARS), loud = [];
  for (let b = 0; b < BARS; b++) { let p = 0; for (let i = b * size; i < (b + 1) * size; i++) p += r.stdout.readInt16LE(i * 2) ** 2; loud.push(Math.sqrt(p / size)); }
  const top = Math.max(...loud); out[e.id] = loud.map((l) => Math.round((l / top) ** 0.8 * 99));
}
writeFileSync(new URL("audio-shapes.json", dir), JSON.stringify(out) + "\n");
console.log(Object.keys(out).length, "outlines");
