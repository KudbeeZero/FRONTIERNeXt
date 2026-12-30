import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import express from "express";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { objectStore } from "./config";
import { assetDelivery, deliveryFromEnv } from "./delivery";
import { buildManifest, copyAssets, KEEP_FOREVER, parseManifest, plan, storedName, summarize, verifyAssets } from "./manifest";
import { presignGet, sha256Hex, signHeaders } from "./sigv4";
import { CorruptObjectError, FolderStore, S3Store, type ObjectStore } from "./store";
import { startTestS3, type TestS3 } from "./testS3";

const who = { keyId: "test-key", secret: "test-secret-value" };
let s3: TestS3, dir: string;
const bucket = (name = "game-public", extra: object = {}) => new S3Store({ endpoint: s3.url, region: "auto", bucket: name, credentials: who, pauseMs: 1, ...extra });
beforeAll(async () => { s3 = await startTestS3(who); });
afterAll(() => s3.close());
beforeEach(async () => {
  s3.objects.clear(); s3.requests.length = 0; s3.faults.length = 0;
  dir = await mkdtemp(path.join(os.tmpdir(), "frontier-assets-"));
  await mkdir(path.join(dir, "art/textures"), { recursive: true });
  await mkdir(path.join(dir, "art/voice"), { recursive: true });
  for (const [f, text] of [["textures/a.webp", "planet"], ["textures/copy.webp", "planet"], ["theme.mp3", "la la la"], ["voice/x.mp3", "private"], ["index.html", "<html>"]]) await writeFile(path.join(dir, "art", f), text);
});
afterEach(() => rm(dir, { recursive: true, force: true }));
const art = () => path.join(dir, "art");

describe("signing", () => {
  // The two worked examples in Amazon's documentation ("Signature Calculations", GET object and presigned URL).
  const doc = { keyId: "AKIA" + "IOSFODNN7EXAMPLE", secret: ["wJalrXUtnFEMI", "K7MDENG", "bPxRfiCYEXAMPLEKEY"].join("/") }, now = new Date("2013-05-24T00:00:00Z"), url = new URL("https://examplebucket.s3.amazonaws.com/test.txt");
  it("matches Amazon's published header example", () => {
    const h = signHeaders({ method: "GET", url, headers: { range: "bytes=0-9" }, payloadHash: sha256Hex(""), region: "us-east-1", now }, doc);
    expect(h.authorization).toContain("Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
  });
  it("matches Amazon's published link example", () => {
    expect(presignGet(url, "us-east-1", 86400, now, doc).searchParams.get("X-Amz-Signature")).toBe("aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
  });
});

describe.each(["folder", "s3"])("the %s store", (kind) => {
  let store: ObjectStore;
  beforeEach(() => { store = kind === "s3" ? bucket() : new FolderStore(path.join(dir, "store")); });
  const as = { contentType: "image/webp", cacheControl: KEEP_FOREVER };
  it("keeps content, type and fingerprint, and says so when there is nothing", async () => {
    const body = Buffer.from([0, 1, 2, 255]);
    await store.put("a/b.webp", body, as);
    expect(await store.get("a/b.webp", sha256Hex(body))).toEqual(body);
    expect(await store.head("a/b.webp")).toEqual({ size: 4, sha256: sha256Hex(body), contentType: "image/webp" });
    expect(await store.get("a/none.webp")).toBeNull();
    expect(await store.head("a/none.webp")).toBeNull();
  });
  it("never returns content that is not what was expected", async () => {
    await store.put("a.webp", Buffer.from("changed"), as);
    await expect(store.get("a.webp", sha256Hex("original"))).rejects.toThrow(CorruptObjectError);
  });
  it("refuses names that leave its own space", async () => {
    for (const bad of ["../x", "a/../../x", "/x", "a//b", "a\\b", "", ".hidden", "a/..", "a?b"]) await expect(store.put(bad, Buffer.from("x"), as)).rejects.toThrow(/valid object name/);
  });
});

describe("the S3 store when things go wrong", () => {
  const put = (s: ObjectStore) => s.put("a.webp", Buffer.from("x"), { contentType: "image/webp", cacheControl: KEEP_FOREVER });
  it("tries again after a fault, a silence and a broken download", async () => {
    await put(bucket());
    for (const fault of ["500", "stall", "cut"] as const) {
      s3.faults.push(fault);
      expect((await bucket("game-public", { timeoutMs: 150 }).get("a.webp"))?.toString()).toBe("x");
    }
  });
  it("gives up with a plain error that holds no credential", async () => {
    s3.faults.push("500", "500", "500");
    const e = await bucket().get("a.webp").catch((x) => x);
    expect(e.message).toBe("GET a.webp: status 500 after 3 tries");
    const refused = await new S3Store({ endpoint: s3.url, region: "auto", bucket: "game-private", credentials: { ...who, secret: "wrong-secret" } }).get("a.webp").catch((x) => x);
    expect(refused.message).toMatch(/refused with status 403/);
    expect(JSON.stringify([e.stack, refused.stack])).not.toMatch(/test-secret|wrong-secret|test-key|Signature/);
  });
  it("opens a private object only through its link, and only that one", async () => {
    const shut = bucket("game-private");
    await put(shut);
    const link = shut.link("a.webp", 60), plain = link.split("?")[0];
    expect((await fetch(plain)).status).toBe(403);
    expect(await (await fetch(link)).text()).toBe("x");
    expect((await fetch(link.replace("a.webp", "b.webp"))).status).toBe(403);
    expect(new URL(shut.link("a.webp", 999_999)).searchParams.get("X-Amz-Expires")).toBe("3600");
    expect(link).not.toContain(who.secret);
  });
});

describe("settings", () => {
  const s3env = { OBJECT_STORE: "s3", OBJECT_STORE_ENDPOINT: "https://x.example", OBJECT_STORE_PUBLIC_BUCKET: "a", OBJECT_STORE_PRIVATE_BUCKET: "b", OBJECT_STORE_KEY_ID: "k", OBJECT_STORE_SECRET: "s" };
  it("is off unless asked for, and complete or refused", () => {
    expect(objectStore("public", {})).toBeNull();
    expect(objectStore("public", s3env)?.kind).toBe("s3");
    expect(objectStore("private", { OBJECT_STORE: "folder", OBJECT_STORE_DIR: dir })?.kind).toBe("folder");
    expect(() => objectStore("public", { ...s3env, OBJECT_STORE_SECRET: "" })).toThrow("OBJECT_STORE_SECRET is missing");
    expect(() => objectStore("public", { ...s3env, OBJECT_STORE_PRIVATE_BUCKET: "a" })).toThrow(/separate buckets/);
    expect(() => objectStore("public", { OBJECT_STORE: "ftp" })).toThrow(/off, folder or s3/);
  });
});

describe("moving the game's files", () => {
  it("lists known files with fingerprinted names, finds doubles, and leaves out what it is told to", async () => {
    const m = await buildManifest(art(), ["voice"]);
    expect(m.files.map((f) => f.path)).toEqual(["textures/a.webp", "textures/copy.webp", "theme.mp3"]);
    expect(m.files[0].key).toBe(`assets/textures/a.${sha256Hex("planet").slice(0, 16)}.webp`);
    expect(summarize(m)).toMatchObject({ files: 3, bytes: 20, duplicates: [{ paths: ["textures/a.webp", "textures/copy.webp"], wasted: 6 }] });
    expect(parseManifest(JSON.parse(JSON.stringify(m)))).toEqual(m);
    await writeFile(path.join(art(), "theme.mp3"), "new song");
    expect((await buildManifest(art(), ["voice"])).version).not.toBe(m.version);
  });
  it("plans without writing, copies once, checks every file, and leaves the originals", async () => {
    const m = await buildManifest(art()), store = bucket();
    expect((await plan(m, store)).every((s) => s.state === "to copy")).toBe(true);
    expect(s3.objects.size).toBe(0);
    expect(await copyAssets(art(), m, store)).toEqual({ copied: 3, bytes: 21, verified: 4 });
    expect(s3.objects.get(`/game-public/${m.files[0].key}`)?.headers).toMatchObject({ "content-type": "image/webp", "cache-control": KEEP_FOREVER });
    expect(await copyAssets(art(), m, store)).toMatchObject({ copied: 0, verified: 4 });
    // Two files with the same content are one stored object.
    expect(s3.objects.size).toBe(3);
    expect(await readFile(path.join(art(), "theme.mp3"), "utf8")).toBe("la la la");
  });
  it("finds damage and loss, and repairs a loss by copying again", async () => {
    const m = await buildManifest(art()), store = bucket();
    await copyAssets(art(), m, store);
    s3.objects.get(`/game-public/${m.files[2].key}`)!.body = Buffer.from("damaged!");
    s3.objects.delete(`/game-public/${m.files[0].key}`);
    expect(await verifyAssets(m, store)).toEqual([{ path: "textures/a.webp", problem: "missing" }, { path: "textures/copy.webp", problem: "missing" }, { path: "theme.mp3", problem: "damaged" }]);
    s3.objects.delete(`/game-public/${m.files[2].key}`);
    expect(await copyAssets(art(), m, store)).toMatchObject({ copied: 2, verified: 4 });
  });
  it("copies nothing over a stored file that has the name but not the content", async () => {
    const m = await buildManifest(art()), store = bucket();
    await store.put(m.files[0].key, Buffer.from("other"), { contentType: "image/webp", cacheControl: KEEP_FOREVER });
    await expect(copyAssets(art(), m, store)).rejects.toThrow(/nothing was copied/);
    expect(s3.objects.size).toBe(1);
  });
  it("gives files outside any folder a name too", () => expect(storedName("a.png", "f".repeat(64))).toBe(`assets/a.${"f".repeat(16)}.png`));
});

describe("delivery", () => {
  async function game(delivery: Awaited<ReturnType<typeof assetDelivery>> | null) {
    const app = express();
    if (delivery) app.use(delivery.handler);
    app.use(express.static(art()));
    const server = app.listen(0); await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { base, close: () => { delivery?.stop(); server.closeAllConnections(); server.close(); } };
  }
  const ready = async () => { const manifest = await buildManifest(art(), ["voice"]); await copyAssets(art(), manifest, bucket()); return manifest; };

  it("sends the browser to storage, for listed files only, with a lasting copy there", async () => {
    const d = await assetDelivery({ origin: `${s3.url}/game-public/`, manifest: await ready(), dir: art() }), g = await game(d);
    try {
      const r = await fetch(`${g.base}/textures/a.webp`, { redirect: "manual" });
      expect(r.status).toBe(302);
      expect(r.headers.get("cache-control")).toBe("public, max-age=300");
      const there = await fetch(`${g.base}/textures/a.webp`);
      expect([await there.text(), there.headers.get("cache-control"), there.headers.get("access-control-allow-origin")]).toEqual(["planet", KEEP_FOREVER, "*"]);
      for (const own of ["/voice/x.mp3", "/index.html", "/textures/a.webp?own=1"]) expect((await fetch(g.base + own, { redirect: "manual" })).status).toBe(200);
    } finally { g.close(); }
  });
  it("serves its own files while storage is down or wrong, and returns by itself", async () => {
    const d = await assetDelivery({ origin: `${s3.url}/game-public`, manifest: await ready(), dir: art() }), g = await game(d);
    const status = async () => (await fetch(`${g.base}/textures/a.webp`, { redirect: "manual" })).status;
    try {
      expect(await status()).toBe(302);
      s3.faults.push("500"); await d.check();
      expect(await status()).toBe(200);
      await d.check();
      expect(await status()).toBe(302);
      const kept = [...s3.objects]; s3.objects.clear(); await d.check();
      expect(await status()).toBe(200);
      for (const [k, v] of kept) s3.objects.set(k, { ...v, body: Buffer.from("wrong") });
      await d.check();
      expect(await status()).toBe(200);
    } finally { g.close(); }
  });
  it("is not used when pages may not read it, which would leave the planet without its pictures", async () => {
    const manifest = await ready();
    s3.cors = false;
    try {
      const d = await assetDelivery({ origin: `${s3.url}/game-public`, manifest, dir: art(), site: "https://game.example/x" });
      expect(d.status().working).toBe(false);
      s3.cors = true;
      expect(await d.check()).toBe(true);
      d.stop();
    } finally { s3.cors = true; }
  });
  it("still has the old version for a page that was open before an update", async () => {
    const old = await ready(), store = bucket();
    await writeFile(path.join(art(), "textures/a.webp"), "new planet");
    const now = await buildManifest(art(), ["voice"]);
    await copyAssets(art(), now, store);
    const key = (m: typeof old) => m.files.find((f) => f.path === "textures/a.webp")!.key;
    expect(key(now)).not.toBe(key(old));
    expect((await store.get(key(old)))?.toString()).toBe("planet");
    expect((await store.get(key(now)))?.toString()).toBe("new planet");
  });
  it("keeps a newer file of this version instead of its older stored copy", async () => {
    const manifest = await ready();
    await writeFile(path.join(art(), "textures/a.webp"), "new planet");
    const d = await assetDelivery({ origin: `${s3.url}/game-public`, manifest, dir: art() }), g = await game(d);
    try { expect(await (await fetch(`${g.base}/textures/a.webp`)).text()).toBe("new planet"); expect(d.status()).toMatchObject({ files: 2, working: true }); } finally { g.close(); }
  });
  it("changes nothing without the setting, and survives a missing or broken list", async () => {
    expect(await deliveryFromEnv(art(), {})).toBeNull();
    expect(await deliveryFromEnv(art(), { ASSET_ORIGIN: "https://x.example" })).toBeNull();
    await writeFile(path.join(art(), "asset-manifest.json"), JSON.stringify({ format: "other" }));
    expect(await deliveryFromEnv(art(), { ASSET_ORIGIN: "https://x.example" })).toBeNull();
  });
});
