/** The list of the game's large files: what each one is called here, what it is called in storage, and what must be inside. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { sha256Hex } from "./sigv4";
import { checkKey, CorruptObjectError, type ObjectStore } from "./store";

export const MANIFEST_FORMAT = "frontier-assets/1";
/** A stored name contains the fingerprint of its content, so a browser may keep the file for good. */
export const KEEP_FOREVER = "public, max-age=31536000, immutable";
const TYPES: Record<string, string> = {
  ".avif": "image/avif", ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".jpg": "image/jpeg", ".ktx2": "image/ktx2", ".mp3": "audio/mpeg",
  ".png": "image/png", ".svg": "image/svg+xml", ".webm": "audio/webm", ".webp": "image/webp", ".woff2": "font/woff2",
};

const entry = z.object({ path: z.string().max(512), key: z.string().max(512), sha256: z.string().regex(/^[0-9a-f]{64}$/), size: z.number().int().min(0), type: z.string().max(100) });
const schema = z.object({ format: z.literal(MANIFEST_FORMAT), version: z.string().regex(/^[0-9a-f]{16}$/), files: z.array(entry).max(20_000) });
export type AssetEntry = z.infer<typeof entry>;
export type AssetManifest = z.infer<typeof schema>;

export const parseManifest = (raw: unknown): AssetManifest => schema.parse(raw);

/** `textures/planet.webp` with content abc… becomes `assets/textures/planet.abcabcabcabc.webp`. */
export function storedName(file: string, sha256: string): string {
  const { dir, name, ext } = path.posix.parse(file);
  return checkKey(["assets", ...(dir ? [dir] : []), `${name}.${sha256.slice(0, 16)}${ext}`].join("/"));
}

/** Everything under `root` that has a known type. `skip` names folders or files, relative to it, that stay where they are. */
export async function buildManifest(root: string, skip: string[] = []): Promise<AssetManifest> {
  const found = (await readdir(root, { recursive: true, withFileTypes: true })).filter((e) => e.isFile())
    .map((e) => path.relative(root, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
    .filter((f) => TYPES[path.extname(f).toLowerCase()] && !skip.some((s) => f === s || f.startsWith(`${s}/`))).sort();
  // The same content is stored once, under the name of the first file that has it.
  const files: AssetEntry[] = [], stored = new Map<string, string>();
  for (const file of found) {
    const body = await readFile(path.join(root, file)), sha256 = sha256Hex(body);
    const type = TYPES[path.extname(file).toLowerCase()], same = `${sha256} ${type}`, key = stored.get(same) ?? storedName(file, sha256);
    stored.set(same, key);
    files.push({ path: file, key, sha256, size: body.length, type });
  }
  return { format: MANIFEST_FORMAT, version: sha256Hex(files.map((f) => `${f.path} ${f.sha256}`).join("\n")).slice(0, 16), files };
}

export interface Summary { files: number; bytes: number; byType: Record<string, { files: number; bytes: number }>; duplicates: { paths: string[]; wasted: number }[] }
export function summarize({ files }: AssetManifest): Summary {
  const byType: Summary["byType"] = {}, same = new Map<string, AssetEntry[]>();
  for (const f of files) {
    const t = (byType[f.type] ??= { files: 0, bytes: 0 });
    t.files += 1; t.bytes += f.size;
    same.set(f.sha256, [...(same.get(f.sha256) ?? []), f]);
  }
  const duplicates = [...same.values()].filter((g) => g.length > 1).map((g) => ({ paths: g.map((f) => f.path), wasted: g[0].size * (g.length - 1) }));
  return { files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), byType, duplicates };
}

export type Step = AssetEntry & { state: "to copy" | "already there" | "different" };
/** Reads only. "different": something else has this name; a fingerprinted name makes that a fault, never a normal update. */
export async function plan(manifest: AssetManifest, store: ObjectStore): Promise<Step[]> {
  return inOrder(manifest.files, async (f) => {
    const there = await store.head(f.key);
    return { ...f, state: !there ? "to copy" : there.size === f.size && there.sha256 === f.sha256 ? "already there" : "different" };
  });
}

/** Copies what is missing and reads every object back. Originals are only read. A second run copies nothing. */
export async function copyAssets(root: string, manifest: AssetManifest, store: ObjectStore): Promise<{ copied: number; bytes: number; verified: number }> {
  const steps = await plan(manifest, store), wrong = steps.filter((s) => s.state === "different");
  if (wrong.length) throw new CorruptObjectError(`${wrong.length} stored files differ from their names, first ${wrong[0].key}; nothing was copied`);
  const todo = [...new Map(steps.filter((s) => s.state === "to copy").map((s) => [s.key, s])).values()];
  await inOrder(todo, async (f) => {
    const body = await readFile(path.join(root, f.path));
    if (sha256Hex(body) !== f.sha256) throw new CorruptObjectError(`${f.path} changed since the list was made`);
    await store.put(f.key, body, { contentType: f.type, cacheControl: KEEP_FOREVER });
  });
  const bad = await verifyAssets(manifest, store);
  if (bad.length) throw new CorruptObjectError(`${bad.length} files are missing or damaged in storage, first ${bad[0].path}`);
  return { copied: todo.length, bytes: todo.reduce((n, f) => n + f.size, 0), verified: manifest.files.length };
}

export async function verifyAssets(manifest: AssetManifest, store: ObjectStore): Promise<{ path: string; problem: "missing" | "damaged" }[]> {
  const all = await inOrder(manifest.files, async (f) => {
    try { return (await store.get(f.key, f.sha256)) ? null : { path: f.path, problem: "missing" as const }; }
    catch (e) { if (e instanceof CorruptObjectError) return { path: f.path, problem: "damaged" as const }; throw e; }
  });
  return all.filter((x) => x !== null);
}

/** Six at a time, results in the original order. */
async function inOrder<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(6, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await run(items[i]); } }));
  return out;
}
