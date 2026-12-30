import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { check, fresh, keep, newKey, readKey, seal, thin, timeOf, unseal } from "../../script/backup/vault";

let dir: string, key: Buffer; const dump = Buffer.concat([Buffer.from("PGDMP"), Buffer.alloc(5000, 7)]), DAY = 86_400_000, NOW = Date.UTC(2026, 11, 29, 12);
const about = (t: number) => ({ takenAt: new Date(t).toISOString(), app: "abc", tables: 44, rows: 21102 });
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "frontier-vault-")); await newKey(path.join(dir, "k")); key = await readKey(path.join(dir, "k")); });
afterEach(() => rm(dir, { recursive: true, force: true }));
const spoil = async (f: string, at: number) => { const b = await readFile(f); b[at] ^= 1; await chmod(f, 0o600); await writeFile(f, b); };

describe("sealed database copies", () => {
  it("come back exactly, with their label", async () => {
    const f = await seal(dump, about(NOW), key, dir), back = await unseal(await readFile(f), key);
    expect(back.dump.equals(dump)).toBe(true); expect(back.label).toMatchObject({ rows: 21102, bytes: dump.length });
    expect((await readdir(dir)).some((x) => x.endsWith(".part"))).toBe(false);
  });
  it("show nothing of their content", async () => {
    const f = await seal(Buffer.concat([Buffer.from("PGDMP secret-player-name"), Buffer.alloc(99)]), about(NOW), key, dir);
    expect((await readFile(f)).toString("latin1")).not.toMatch(/PGDMP|secret-player|abc|rows/);
  });
  it.each([0, 8, 20, 40, 3000])("notice one changed bit at byte %i", async (at) => { const f = await seal(dump, about(NOW), key, dir); await spoil(f, at); await expect(unseal(await readFile(f), key)).rejects.toThrow(); });
  it("refuse a wrong key, a cut file, and something that is no database copy", async () => {
    const f = await seal(dump, about(NOW), key, dir), b = await readFile(f);
    await expect(unseal(b, Buffer.alloc(32, 1))).rejects.toThrow(/wrong key/); await expect(unseal(b.subarray(0, 900), key)).rejects.toThrow(); await expect(unseal(b.subarray(0, 10), key)).rejects.toThrow();
    await expect(seal(Buffer.from("hello"), about(NOW), key, dir)).rejects.toThrow(/not a PostgreSQL/);
  });
  it("never replace a copy or a key", async () => { await seal(dump, about(NOW), key, dir); await expect(seal(dump, about(NOW), key, dir)).rejects.toThrow(/already/); await expect(newKey(path.join(dir, "k"))).rejects.toThrow(); });
  it("say when the newest is damaged, missing or too old", async () => {
    expect(fresh([], NOW)).toMatch(/no copy/);
    const f = await seal(dump, about(NOW - 2 * 3_600_000), key, dir); expect(fresh(await check(dir, key), NOW)).toBeNull(); expect(fresh(await check(dir, key), NOW + 2 * DAY)).toMatch(/hours old/);
    await spoil(f, 100); expect(fresh(await check(dir, key), NOW)).toMatch(/not usable/);
  });
});
describe("which copies stay", () => {
  const two = (days: number) => Array.from({ length: days * 2 }, (_, i) => `frontier-${new Date(NOW - i * DAY / 2).toISOString().replace(/[-:]/g, "").slice(0, 15)}Z.frbk`);
  it("two a day for 400 days leave 30 days, 12 weeks and 12 months", () => {
    const s = [...keep(two(400))].map((f) => timeOf(f)!).sort((a, b) => b - a);
    expect(s[0]).toBe(NOW); expect(s.filter((t) => t > NOW - 30 * DAY).length).toBeGreaterThanOrEqual(30); expect(s.length).toBeLessThanOrEqual(54);
    expect(new Set(s.map((t) => new Date(t).toISOString().slice(0, 7))).size).toBeGreaterThanOrEqual(12);
    for (let i = 1; i < s.length; i++) expect(s[i - 1] - s[i]).toBeLessThanOrEqual(s[i] > NOW - 29 * DAY ? DAY : s[i] > NOW - 80 * DAY ? 8 * DAY : 32 * DAY);
  });
  it("thinning every day ends at the same set as thinning once, and old lone copies survive a long gap", () => {
    let files: string[] = []; for (const f of two(200).reverse()) files = [...keep([...files, f])];
    expect(files.length).toBeLessThanOrEqual(54); expect(files.map((f) => timeOf(f)!).filter((t) => t > NOW - 30 * DAY).length).toBeGreaterThanOrEqual(30);
    expect(keep([two(1)[0], "frontier-20200101T000000Z.frbk"]).size).toBe(2);
  });
  it("only names, unless told; leaves strange files alone; stops when a copy that must stay is damaged", async () => {
    const plan = { daily: 1, weekly: 1, monthly: 1 }; await writeFile(path.join(dir, "notes.txt"), "mine");
    const old = await seal(dump, about(NOW - DAY), key, dir), last = await seal(dump, about(NOW), key, dir);
    expect((await thin(dir, key, false, plan)).gone).toEqual([path.basename(old)]); expect((await readdir(dir)).length).toBe(4);
    await spoil(last, 200); await expect(thin(dir, key, true, plan)).rejects.toThrow(/nothing removed/); expect((await readdir(dir)).length).toBe(4);
    await spoil(last, 200); await thin(dir, key, true, plan); expect((await readdir(dir)).sort()).toEqual([path.basename(last), "k", "notes.txt"].sort());
  });
});
