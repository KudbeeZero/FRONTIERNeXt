import { join } from "node:path";
import { appendFileSync, cpSync, existsSync, readFileSync, statSync } from "node:fs";
// The rules of recording voices: what a line is, what it costs, and when nothing may be sent. No network in here except
// through the `send` that is handed in, so all of it can be tested without the service.
import { createHash } from "node:crypto";

export function parseScript(text) {
  const lines = [], seen = new Set();
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim() || raw.startsWith("#")) return;
    const [id, character, priority, words] = raw.split(" | ").map((s) => s.trim());
    if (!words || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(id) || !(Number(priority) >= 1 && Number(priority) <= 6)) throw new Error(`script line ${i + 1} is not readable: ${raw}`);
    if (seen.has(id)) throw new Error(`the id ${id} is used twice`);
    seen.add(id); lines.push({ id, character, priority: Number(priority), text: words });
  });
  return lines;
}
export const hashOf = (line, cast) => { const c = cast.characters[line.character], s = c.settings; return createHash("sha256").update(JSON.stringify([cast.model, c.voice, s.stability, s.similarity_boost, s.style, line.text])).digest("hex").slice(0, 20); };
export const fileOf = (line) => `${line.id.split(".")[0]}/${line.id}.webm`;
export const cost = (lines, cast) => ({ lines: lines.length, characters: lines.reduce((n, l) => n + l.text.length, 0), credits: Math.ceil(lines.reduce((n, l) => n + l.text.length, 0) * cast.creditsPerCharacter) });

/** The last thing that happened to each line. "started" without an ending means: maybe paid, never heard back. */
export function stateOf(history) { const last = new Map(); for (const h of history) last.set(h.id, h); return last; }
/** Lines that still need recording: never made, or the words, voice or settings have changed, or the file is gone. */
export const missing = (lines, cast, history, exists) => { const last = stateOf(history); return lines.filter((l) => { const h = last.get(l.id); return h?.status !== "started" && !(h?.status === "done" && h.hash === hashOf(l, cast) && exists(fileOf(l))); }); };
export const uncertain = (history) => [...stateOf(history).values()].filter((h) => h.status === "started").map((h) => h.id);

/** Recording is a deliberate act of a developer. Anything automatic is refused. */
export function refuseWhere(env) {
  if (env.CI) return "this is an automatic build (CI)";
  if (env.VITEST || env.NODE_ENV === "test") return "this is a test run";
  if (env.NODE_ENV === "production") return "this is a production environment";
  if (env.npm_lifecycle_event && !/^voices/.test(env.npm_lifecycle_event)) return `this runs inside the script "${env.npm_lifecycle_event}"`;
  return null;
}
export function refuseBatch(lines, cast, { approve = 0, left = Infinity, history = [] }) {
  const c = cost(lines, cast), open = uncertain(history);
  if (open.length) return `the outcome of ${open.join(", ")} is not known. Listen, then run: resolve <id> done|failed`;
  const unapproved = [...new Set(lines.map((l) => l.character))].filter((x) => !cast.characters[x]?.approved);
  if (unapproved.length) return `no voice has been approved yet for: ${unapproved.join(", ")}`;
  if (c.characters > cast.mostCharactersPerRun) return `${c.characters} characters is more than the limit of ${cast.mostCharactersPerRun} for one run`;
  if (!(approve >= c.credits)) return `this would use ${c.credits} credits. Approve it with --approve ${c.credits}`;
  if (c.credits > left) return `this would use ${c.credits} credits and the account has ${left} left`;
  return null;
}
/** One after the other, each asked for once. The first problem stops the run: nothing is ever repeated by itself. */
export async function record(lines, cast, { send, save, note }) {
  let done = 0;
  for (const l of lines) {
    const base = { id: l.id, character: l.character, voice: cast.characters[l.character].voice, model: cast.model, hash: hashOf(l, cast), characters: l.text.length };
    note({ ...base, status: "started" });
    let answer; try { answer = await send(l); } catch { return { done, stopped: `${l.id}: no answer came back. It may have been charged` }; }
    if (!answer.ok) { note({ ...base, status: "refused", why: answer.why }); return { done, stopped: `${l.id}: refused (${answer.why})` }; }
    const file = await save(l, answer.audio); note({ ...base, status: "done", ...file }); done++;
  }
  return { done, stopped: null };
}

/**
 * Copies recordings and examples from a backup folder, or another checkout's script and audio folders, so a second
 * copy of the game can speak without a key. Only sound files and their lists are taken.
 */
export function bring(from, out, logFile) {
  const source = [join(from, "voices"), from].find((d) => existsSync(join(d, "voices.json")));
  if (!source) throw new Error(`no voices in ${from}`);
  let files = 0;
  cpSync(source, out, { recursive: true, filter: (f) => { if (statSync(f).isDirectory()) return true; const take = /\.(webm|mp3|json)$/i.test(f); if (take) files++; return take; } });
  const read = (f) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()) : []);
  const have = new Set(read(logFile)), fresh = read(join(from, "generation-history.jsonl")).filter((l) => !have.has(l));
  if (fresh.length) appendFileSync(logFile, `${fresh.join("\n")}\n`);
  return { files, history: fresh.length };
}
