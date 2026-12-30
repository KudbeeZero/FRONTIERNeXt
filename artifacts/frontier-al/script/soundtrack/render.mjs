// Renders the score to client/public/audio and writes the manifest.
//   node script/soundtrack/render.mjs            everything
//   node script/soundtrack/render.mjs <id> …     only these (or a whole kind: music, ambience, effects)
// Needs ffmpeg on the path. Nothing is downloaded and nothing is sent anywhere.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BEDS, EFFECTS, PIECES, seedOf } from "./score.mjs";
import { SR, master, wav } from "./synth.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), OUT = join(HERE, "../../client/public/audio"), MANIFEST = join(OUT, "audio-manifest.json");
const FOLDER = { "the-last-frontier": "frontier-main-theme", "a-world-awakens": "frontier-main-theme", "beneath-alien-skies": "exploration", "the-quiet-distance": "exploration", "first-settlement": "settlement", "the-living-economy": "settlement", "the-commanders-oath": "commander", "architects-of-tomorrow": "commander", "forged-in-steel": "commander", "gathering-storm": "military", "worlds-at-war": "military", "against-all-odds": "military", "hold-the-line": "military", "rise-of-a-civilization": "victory", "beyond-the-horizon": "victory", "what-remains": "defeat" };
const BED = { space: "space", settlement: "settlement", headquarters: "headquarters", workshop: "headquarters" };
const all = [...Object.keys(PIECES).map((id) => ["music", id]), ...Object.keys(BEDS).map((id) => ["ambience", id]), ...Object.keys(EFFECTS).map((id) => ["effects", id])];
const fileOf = (kind, id) => kind === "music" ? `music/${FOLDER[id] ?? "doctrine"}/${id}.webm` : kind === "ambience" ? `ambience/${BED[id] ?? "terrain"}/${id}.webm` : `effects/${EFFECTS[id].group}/${id}.webm`;
/** Loudness by role: the planet is quieter than a battle, and nothing arrives louder than the theme. */
const LEVEL = { "beneath-alien-skies": 0.075, "the-quiet-distance": 0.075, "what-remains": 0.085, "the-living-economy": 0.09, "architects-of-tomorrow": 0.09, "first-settlement": 0.1, "worlds-at-war": 0.14, "against-all-odds": 0.14, "rise-of-a-civilization": 0.14 };

function one(kind, id) {
  seedOf(id); const t0 = Date.now(), src = (kind === "music" ? PIECES : kind === "ambience" ? BEDS : EFFECTS)[id], { mix, out, cueTimes } = src.make();
  if (kind === "effects") master(mix, { room: 1.4, wet: 0.3, level: 0.13, peak: 0.6, fadeOut: Math.min(0.5, mix.n / SR / 3) });
  else if (kind === "ambience") master(mix, { room: 3, wet: 0.35, level: 0.028, peak: 0.5 });
  else master(mix, { level: LEVEL[id] ?? 0.115, fadeOut: 2.5 });
  const file = join(OUT, fileOf(kind, id)), tmp = `${file}.wav`; mkdirSync(dirname(file), { recursive: true }); writeFileSync(tmp, wav(mix));
  const rate = kind === "effects" ? "64k" : kind === "ambience" ? "64k" : "96k";
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", tmp, "-c:a", "libopus", "-b:a", rate, "-ar", "48000", "-map_metadata", "-1", "-fflags", "+bitexact", file], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  const l = spawnSync("ffmpeg", ["-hide_banner", "-i", tmp, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" }).stderr, last = (re) => { const m = [...l.matchAll(re)]; return m.length ? Number(m[m.length - 1][1]) : null; };
  rmSync(tmp);
  const seconds = +(mix.n / SR).toFixed(2), next = kind === "ambience" ? { overlap: 5, out: +out.toFixed(2) } : kind === "music" ? { out: +out.toFixed(2) } : {};
  return { id, kind, title: src.title ?? src.role, role: src.role, file: fileOf(kind, id), seconds, ...next, ...(cueTimes ? { cues: cueTimes } : {}), lufs: last(/I:\s+(-?[\d.]+) LUFS/g), peakDb: last(/Peak:\s+(-?[\d.]+) dBFS/g), bytes: statSync(file).size, tookMs: Date.now() - t0 };
}

if (process.argv[2] === "--one") { const e = one(process.argv[3], process.argv[4]); process.stdout.write(JSON.stringify(e)); }
else {
  const want = process.argv.slice(2), jobs = all.filter(([kind, id]) => !want.length || want.includes(id) || want.includes(kind)), done = [], at = Number(process.env.JOBS ?? 4); let failed = 0;
  const next = () => new Promise((resolve) => { const job = jobs.shift(); if (!job) return resolve(); const p = spawn(process.execPath, [fileURLToPath(import.meta.url), "--one", ...job], { stdio: ["ignore", "pipe", "inherit"] }); let s = ""; p.stdout.on("data", (d) => (s += d)); p.on("close", (c) => { if (c) { failed++; console.log(`FAILED ${job[1]}`); } else { const e = JSON.parse(s); console.log(`${e.id.padEnd(24)} ${String(e.seconds).padStart(7)} s ${String(e.lufs).padStart(6)} LUFS ${String(e.peakDb).padStart(6)} dB ${String(Math.round(e.bytes / 1024)).padStart(5)} KB in ${(e.tookMs / 1000).toFixed(0)} s`); delete e.tookMs; done.push(e); } resolve(next()); }); });
  await Promise.all(Array.from({ length: at }, next));
  const old = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, "utf8")).entries : [], fresh = new Map([...old, ...done].map((e) => [e.id + e.kind, e]));
  const entries = all.map(([kind, id]) => fresh.get(id + kind)).filter(Boolean);
  writeFileSync(MANIFEST, `${JSON.stringify({ about: "Original FRONTIER score, composed for this game and synthesised by script/soundtrack. No samples or recordings.", format: "WebM, Opus, 48 kHz stereo", entries }, null, 1)}\n`);
  if (failed) process.exitCode = 1;
}
