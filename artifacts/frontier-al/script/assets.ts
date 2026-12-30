/**
 * The game's large files and object storage. Without a command that says "copy", nothing is ever written to storage.
 *
 *   tsx script/assets.ts list   [--root client/public] [--skip story,audio/voice]   count, sizes, doubles; writes the list to --out
 *   tsx script/assets.ts plan                                                       what a copy would do (a dry run; reads storage)
 *   tsx script/assets.ts copy   --yes                                               copies what is missing, then reads everything back
 *   tsx script/assets.ts verify                                                     reads everything back
 *
 * Where storage is comes from OBJECT_STORE and its settings (docs/OBJECT_STORAGE.md). Originals are only read.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { objectStore } from "../server/objectStore/config";
import { buildManifest, copyAssets, plan, summarize, verifyAssets } from "../server/objectStore/manifest";

const mb = (n: number) => `${(n / 1e6).toFixed(2)} MB`;

async function main() {
  const { positionals: [command], values: v } = parseArgs({ allowPositionals: true, options: { root: { type: "string", default: "client/public" }, skip: { type: "string", default: "" }, out: { type: "string" }, yes: { type: "boolean" } } });
  if (!["list", "plan", "copy", "verify"].includes(command)) throw new Error("say list, plan, copy or verify");
  const started = Date.now(), manifest = await buildManifest(v.root!, v.skip!.split(",").filter(Boolean)), sum = summarize(manifest);
  console.log(`${sum.files} files, ${mb(sum.bytes)}, list ${manifest.version}`);
  if (v.out) { await mkdir(path.dirname(path.resolve(v.out)), { recursive: true }); await writeFile(v.out, JSON.stringify(manifest)); }
  if (command === "list") {
    for (const [type, t] of Object.entries(sum.byType).sort((a, b) => b[1].bytes - a[1].bytes)) console.log(`  ${type}: ${t.files}, ${mb(t.bytes)}`);
    for (const d of sum.duplicates) console.log(`  the same content, ${mb(d.wasted)} too much: ${d.paths.join(" = ")}`);
    return;
  }
  const store = objectStore("public");
  if (!store) throw new Error("OBJECT_STORE is off");
  if (command === "verify") {
    const bad = await verifyAssets(manifest, store);
    for (const b of bad) console.log(`  ${b.problem}: ${b.path}`);
    console.log(bad.length ? `${bad.length} files are not right` : "every file is there and intact");
    if (bad.length) process.exitCode = 1;
  } else if (command === "plan" || !v.yes) {
    const steps = await plan(manifest, store);
    for (const state of ["to copy", "already there", "different"] as const) { const s = steps.filter((x) => x.state === state); console.log(`  ${state}: ${s.length}, ${mb(s.reduce((n, f) => n + f.size, 0))}`); }
    if (command === "copy") throw new Error("nothing was copied: add --yes");
  } else {
    const r = await copyAssets(v.root!, manifest, store);
    console.log(`copied ${r.copied} files, ${mb(r.bytes)}; ${r.verified} read back and intact`);
  }
  console.log(`${Date.now() - started} ms`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : "failed"); process.exitCode = 1; });
