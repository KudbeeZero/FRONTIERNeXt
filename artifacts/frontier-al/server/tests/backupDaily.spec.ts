import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { age, daily, lifecycle, placesFor, plain, report, STATUS, week, type Copy, type Outcome } from "../../script/backup/daily";
import { lockFrom, newPair, openerFrom, openWith } from "../../script/backup/envelope";
import { S3Store } from "../objectStore/store";
import { startTestS3, type TestS3 } from "../objectStore/testS3";

const NOW = new Date("2026-12-29T12:00:00Z"), who = { keyId: "k", secret: "s3cret-value" };
const copy = (o: Partial<Copy> = {}): Copy => ({ dump: Buffer.concat([Buffer.from("PGDMP private-player-name"), Buffer.alloc(4000, 5)]), takenAt: NOW, tables: 44, rows: 21102, ...o });
let dir: string, s3: TestS3, store: S3Store, lock: ReturnType<typeof lockFrom>, priv: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "frontier-daily-")); priv = path.join(dir, "private.pem"); lock = lockFrom(await newPair(priv)); s3 = await startTestS3(who); store = new S3Store({ endpoint: s3.url, region: "auto", bucket: "frontier-backups", credentials: who, pauseMs: 1, tries: 2, timeoutMs: 500 }); });
afterEach(async () => { await s3.close(); await rm(dir, { recursive: true, force: true }); });
const run = (o: Partial<Copy> = {}, at: Partial<Parameters<typeof daily>[0]> = {}) => daily({ take: async () => copy(o), store, lock, app: "abc", ...at });
const at = (key: string) => s3.objects.get(`/frontier-backups/${key}`)!;

describe("the daily copy", () => {
  it("is stored for the day, the week and the month, read back, and opens only with the private key", async () => {
    const o = await run(), to = placesFor(NOW); expect(o).toMatchObject({ ok: true, step: "done", stored: [to.daily, to.weekly, to.monthly] });
    const file = at(to.daily).body; expect(file.includes("private-player-name")).toBe(false);
    const back = openWith(await openerFrom(priv), file); expect(back.dump.equals(copy().dump)).toBe(true); expect(back.label).toMatchObject({ rows: 21102, app: "abc" });
    expect(() => openWith(generateKeyPairSync("x25519").privateKey, file)).toThrow(/wrong key/);
    for (const i of [0, 10, 40, 60, file.length - 1]) { const bad = Buffer.from(file); bad[i] ^= 1; expect(() => openWith(generateKeyPairSync("x25519").privateKey, bad)).toThrow(); }
  });
  it("adds only the day's file on later days of the same week and month", async () => {
    await run(); const o = await run({ takenAt: new Date(+NOW + 86_400_000) }); expect(o.stored).toEqual(["daily/20261230T120000Z.frbk"]);
    expect(week(new Date("2027-01-01T00:00:00Z"))).toBe("2026-W53"); expect(week(new Date("2027-01-04T00:00:00Z"))).toBe("2027-W01");
  });
  it("reports an empty or unreadable database as a failure and leaves the last good note alone", async () => {
    await run(); const note = at(STATUS).body.toString();
    expect(await run({ tables: 0, rows: 0 })).toMatchObject({ ok: false, step: "check" });
    expect(await run({}, { take: async () => { throw new Error("connect ECONNREFUSED postgres://game:hunter2@db:5432/x"); } })).toMatchObject({ ok: false, step: "take", words: expect.not.stringMatching(/hunter2/) });
    expect(await run({ dump: Buffer.from("not a copy") })).toMatchObject({ ok: false, step: "seal" });
    expect(at(STATUS).body.toString()).toBe(note);
  });
  it("fails when storage refuses, breaks off or changes what was stored", async () => {
    s3.faults.push("500", "500"); expect(await run()).toMatchObject({ ok: false, step: "store" });
    const wrong = new S3Store({ endpoint: s3.url, region: "auto", bucket: "frontier-backups", credentials: { ...who, secret: "other" }, tries: 1 });
    const o = await run({}, { store: wrong }); expect(o.ok).toBe(false); expect(o.words).not.toMatch(/other|s3cret/);
    const changes = { kind: "s3", link: () => null, head: async () => null, put: async () => {}, get: async () => { throw new Error("the content is not what was stored"); } } as never; expect(await run({}, { store: changes })).toMatchObject({ ok: false, step: "verify" });
  });
  it("knows the age of the newest copy without any key", async () => {
    expect(await age(store, +NOW)).toMatchObject({ ok: false, words: "No backup has been noted." });
    await run(); expect(await age(store, +NOW + 3 * 3_600_000)).toMatchObject({ ok: true, hours: 3 });
    expect(await age(store, +NOW + 30 * 3_600_000)).toMatchObject({ ok: false, words: "The newest copy is 30 hours old." });
    s3.objects.delete(`/frontier-backups/${placesFor(NOW).daily}`); expect(await age(store, +NOW + 3_600_000)).toMatchObject({ ok: false });
    await s3.close(); expect((await age(store, +NOW)).words).toBe("The backup storage does not answer."); s3 = await startTestS3(who);
  });
  it("tells of a failure, stays silent about nothing, and shows no secret", async () => {
    const said: [string, string][] = [], send = (async (u: string, i: RequestInit) => { said.push([u, String(i.body)]); return new Response("ok"); }) as never;
    const bad = { ok: false, step: "take", words: "Backup failed", stored: [] } as Outcome, good = { ok: true, step: "done", words: "fine", stored: [] } as Outcome;
    expect(await report(bad, { alert: "a", beat: "b" }, send)).toBe(true); expect(await report(good, { alert: "a", beat: "b" }, send)).toBe(true); expect(said.map((x) => x[0])).toEqual(["a", "b"]);
    expect(await report(bad, {}, send)).toBe(false); expect(await report(bad, { alert: "a" }, (async () => { throw 1; }) as never)).toBe(false);
    expect(plain(new Error("x postgres://u:p@h/d password=abc\nsecond line"))).toBe("x [address] password [hidden]");
  });
  it("never overwrites a private key and never prints it", async () => {
    const before = await readFile(priv, "utf8"); await expect(newPair(priv)).rejects.toThrow(); expect(await readFile(priv, "utf8")).toBe(before);
    expect(() => lockFrom(before)).toThrow("this is not a public backup key"); await expect(openerFrom(path.join(dir, "none"))).rejects.toThrow("does not hold a private backup key");
  });
  it("turns the plan into the storage's own rules and refuses a plan that keeps almost nothing", () => {
    expect(lifecycle().Rules.map((r) => [r.Filter.Prefix, r.Expiration.Days])).toEqual([["daily/", 30], ["weekly/", 84], ["monthly/", 372]]);
    expect(lifecycle({ BACKUP_KEEP_DAYS: "60" }).Rules[0].Expiration.Days).toBe(60);
    for (const bad of ["0", "3", "x", "1.5"]) expect(() => lifecycle({ BACKUP_KEEP_DAYS: bad })).toThrow(/BACKUP_KEEP_DAYS/);
  });
});
