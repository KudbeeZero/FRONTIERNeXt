/**
 * node --import tsx script/backup/cli.ts key <key file> | seal <copy> <folder> <key file> <app sha> <taken at> <tables> <rows> | check <folder> <key file> | thin <folder> <key file> [--yes] | open <sealed file> <key file> <out>
 * Files on this computer only. The key is never printed.
 */
import { readFile, writeFile } from "node:fs/promises";
import { check, fresh, newKey, readKey, seal, thin, unseal } from "./vault";
const [, , what, ...a] = process.argv, say = (x: unknown) => console.log(typeof x === "string" ? x : JSON.stringify(x, null, 1));
try {
  if (what === "key") { await newKey(a[0]); say("key written; keep a second copy away from the backups"); }
  else if (what === "seal") say(await seal(await readFile(a[0]), { app: a[3], takenAt: a[4], tables: Number(a[5]), rows: Number(a[6]) }, await readKey(a[2]), a[1]));
  else if (what === "check") { const r = await check(a[0], await readKey(a[1])), late = fresh(r, Date.now()); say(r); if (late) say(`WARNING: ${late}`); if (late || r.some((x) => !x.ok)) process.exitCode = 1; }
  else if (what === "thin") { const r = await thin(a[0], await readKey(a[1]), a.includes("--yes")); say({ ...r, removed: a.includes("--yes") }); }
  else if (what === "open") { const { label, dump } = await unseal(await readFile(a[0]), await readKey(a[1])); await writeFile(a[2], dump, { flag: "wx", mode: 0o600 }); say(label); }
  else { say("key | seal | check | thin | open"); process.exitCode = 2; }
} catch (e) { console.error(`FAILED: ${(e as Error).message}`); process.exitCode = 1; }
