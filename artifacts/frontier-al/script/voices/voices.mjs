// FRONTIER voices: a private tool for the developer's own computer. The game never uses it and never calls the service.
//   node script/voices/voices.mjs estimate [all | character | id …]     what it would cost (sends nothing)
//   … record missing [character | id …] --env <file> --approve <credits>  only what is not recorded yet
//   … record again <id …> --env <file> --approve <credits>                exactly these, on purpose
//   … previews --env <file>      fetch the service's own free examples of the candidate voices
//   … account --env <file>       plan and credits left
//   … resolve <id> done|failed   after a run that was cut off
//   … validate | export | backup <folder> | play <id>
//   … import <folder>            recordings and examples from a backup or another copy (no key, nothing sent)
// The key is read from ELEVENLABS_API_KEY in the file given with --env. It is never printed, stored or passed on.
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bring, cost, fileOf, missing, parseScript, record, refuseBatch, refuseWhere, stateOf, uncertain } from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), OUT = join(HERE, "../../client/public/audio/voices"), LOG = join(HERE, "generation-history.jsonl");
const cast = JSON.parse(readFileSync(join(HERE, "characters.json"), "utf8")), lines = parseScript(readFileSync(join(HERE, "script.txt"), "utf8"));
const history = () => (existsSync(LOG) ? readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const note = (h) => appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), ...h })}\n`);
const args = process.argv.slice(2), opt = (n) => { const i = args.indexOf(n); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const envFile = opt("--env"), approve = Number(opt("--approve") ?? 0), [command, ...rest] = args;
const exists = (f) => existsSync(join(OUT, f));
const pick = (want) => { if (!want.length || want[0] === "all") return lines; const hit = lines.filter((l) => want.includes(l.id) || want.includes(l.character)); if (!hit.length) stop(`nothing is called ${want.join(", ")}`); return hit; };
function stop(why) { console.error(`Stopped: ${why}.`); process.exit(2); }
let secret = "";
const key = () => { if (!secret) { if (!envFile || !existsSync(envFile)) stop("give the settings file that holds the key with --env"); secret = [...readFileSync(envFile, "utf8").matchAll(/^\s*(?:export )?ELEVENLABS_API_KEY=(.*)$/gm)].map((m) => m[1].trim().replace(/^["']|["']$/g, "")).filter(Boolean).at(-1) ?? ""; if (!secret) stop("that file has no ELEVENLABS_API_KEY"); } return secret; };
const clean = (s) => String(s).split(secret || "\0").join("<key>").slice(0, 240);
const ask = (path, init = {}) => { const no = refuseWhere(process.env); if (no) stop(no); return fetch(`https://api.elevenlabs.io${path}`, { ...init, headers: { "xi-api-key": key(), ...init.headers } }); };
const account = async () => { const r = await ask("/v1/user/subscription"), j = await r.json(); if (!r.ok) stop(clean(JSON.stringify(j))); return { plan: j.tier, status: j.status, used: j.character_count, limit: j.character_limit, left: j.character_limit - j.character_count }; };
const measure = (path) => +Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], { encoding: "utf8" }).stdout).toFixed(2);
/** Silence trimmed, rumble removed, every voice equally loud. */
function encode(audio, path) { mkdirSync(dirname(path), { recursive: true }); const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", "pipe:0", "-af", "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,highpass=f=70,loudnorm=I=-18:TP=-2:LRA=7,apad=pad_dur=0.15", "-c:a", "libopus", "-b:a", "64k", "-ac", "1", "-ar", "48000", "-map_metadata", "-1", path], { input: audio }); if (r.status !== 0) throw new Error(String(r.stderr)); }

/** What the game reads: only lines that are really there. And, for the audition page, the cast with the whole script. */
function exportAll() {
  const last = stateOf(history()), entries = {}; mkdirSync(OUT, { recursive: true });
  for (const l of lines) { const h = last.get(l.id); if (h?.status === "done" && exists(fileOf(l))) entries[l.id] = { character: l.character, name: cast.characters[l.character].name, priority: l.priority, text: l.text, file: fileOf(l), seconds: h.seconds }; }
  writeFileSync(join(OUT, "voices.json"), JSON.stringify({ entries }));
  const labels = existsSync(join(OUT, "previews/previews.json")) ? JSON.parse(readFileSync(join(OUT, "previews/previews.json"), "utf8")) : {};
  writeFileSync(join(OUT, "audition.json"), JSON.stringify({ credits: cost(lines, cast), characters: Object.entries(cast.characters).map(([id, c]) => ({ id, name: c.name, direction: c.direction, approved: c.approved, voice: c.voice, candidates: c.candidates.map((v) => ({ id: v, ...(labels[v] ?? { name: v, about: "", file: null }) })), sample: c.sample, lines: lines.filter((l) => l.character === id).map((l) => ({ id: l.id, text: l.text, recorded: !!entries[l.id] })) })) }));
  console.log(`${Object.keys(entries).length} of ${lines.length} lines recorded; lists written to ${OUT}`);
}

if (command === "estimate") {
  const some = pick(rest), todo = missing(some, cast, history(), exists);
  for (const c of Object.keys(cast.characters)) { const mine = todo.filter((l) => l.character === c); if (mine.length) console.log(cast.characters[c].name.padEnd(20), String(mine.length).padStart(4), "lines", String(cost(mine, cast).credits).padStart(6), "credits"); }
  console.log("Not recorded yet:", cost(todo, cast)); const open = uncertain(history()); if (open.length) console.log("Outcome not known:", open.join(", "));
} else if (command === "account") console.log(await account());
else if (command === "record") {
  const no = refuseWhere(process.env); if (no) stop(no);
  const how = rest.shift(); if (how !== "missing" && how !== "again") stop('say "record missing" or "record again"'); if (how === "again" && !rest.length) stop("name the lines to record again");
  const todo = how === "again" ? pick(rest) : missing(pick(rest), cast, history(), exists); if (!todo.length) { console.log("Everything asked for is already recorded. Nothing was sent."); process.exit(0); }
  const before = refuseBatch(todo, cast, { approve, history: history() }); if (before) stop(before);
  const a = await account(), short = refuseBatch(todo, cast, { approve, history: history(), left: a.left }); if (short) stop(short);
  const r = await record(todo, cast, {
    send: async (l) => { const c = cast.characters[l.character], res = await ask(`/v1/text-to-speech/${c.voice}?output_format=mp3_44100_128`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: l.text, model_id: cast.model, voice_settings: { ...c.settings, use_speaker_boost: true } }) }); return res.ok ? { ok: true, audio: Buffer.from(await res.arrayBuffer()) } : { ok: false, why: `${res.status} ${clean(await res.text())}` }; },
    save: (l, audio) => { const p = join(OUT, fileOf(l)); encode(audio, p); console.log("recorded", l.id); return { file: fileOf(l), seconds: measure(p), bytes: statSync(p).size, plan: a.plan }; }, note,
  });
  exportAll(); console.log(r.done, "recorded.", r.stopped ? `Stopped at ${r.stopped}.` : ""); console.log("Credits now:", await account()); if (r.stopped) process.exit(1);
} else if (command === "previews") {
  const want = new Set(Object.values(cast.characters).flatMap((c) => c.candidates)), r = await ask("/v1/voices"), all = (await r.json()).voices ?? [], out = {}; mkdirSync(join(OUT, "previews"), { recursive: true });
  for (const v of all.filter((x) => want.has(x.voice_id))) { const [name, about = ""] = v.name.split(" - "), file = `previews/${v.voice_id}.mp3`; if (!exists(file) && v.preview_url) { const p = await fetch(v.preview_url); if (p.ok) writeFileSync(join(OUT, file), Buffer.from(await p.arrayBuffer())); } out[v.voice_id] = { name, about: [about, v.labels?.accent].filter(Boolean).join(", "), file: exists(file) ? file : null }; }
  writeFileSync(join(OUT, "previews/previews.json"), JSON.stringify(out)); console.log(Object.keys(out).length, "of", want.size, "candidate voices have an example. No credits used."); exportAll();
} else if (command === "resolve") { const [id, how] = rest; if (!uncertain(history()).includes(id) || !["done", "failed"].includes(how)) stop("name a line whose outcome is not known, and done or failed"); const h = stateOf(history()).get(id), l = lines.find((x) => x.id === id); if (how === "done" && !exists(fileOf(l))) stop("there is no recording of that line"); note({ ...h, at: undefined, status: how === "done" ? "done" : "refused", ...(how === "done" ? { seconds: measure(join(OUT, fileOf(l))) } : {}) }); exportAll(); }
else if (command === "validate") { let bad = 0; const last = stateOf(history()); for (const l of lines) { const h = last.get(l.id); if (h?.status !== "done") continue; const p = join(OUT, fileOf(l)), s = existsSync(p) ? measure(p) : 0; if (!(s > 0.3 && s < 30)) { bad++; console.log("BAD", l.id, s, "s"); } } console.log(bad ? `${bad} bad` : "Every recording can be read."); process.exit(bad ? 1 : 0); }
else if (command === "export") exportAll();
else if (command === "backup") { const to = rest[0]; if (!to) stop("name a folder"); mkdirSync(to, { recursive: true }); cpSync(OUT, join(to, "voices"), { recursive: true }); for (const f of ["script.txt", "characters.json", "generation-history.jsonl"]) if (existsSync(join(HERE, f))) cpSync(join(HERE, f), join(to, f)); console.log("Copied to", to); }
else if (command === "import") { const from = rest[0]; if (!from) stop("name the folder to copy from"); try { const r = bring(from, OUT, LOG); console.log(r.files, "files copied;", r.history, "history lines added."); } catch (e) { stop(e.message); } }
else if (command === "play") { const l = pick(rest)[0]; if (!exists(fileOf(l))) stop("that line is not recorded"); spawnSync("ffplay", ["-v", "error", "-autoexit", "-nodisp", join(OUT, fileOf(l))]); }
else { console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n")); }
