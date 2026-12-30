import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import fs from "node:fs";
import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";
import { isFingerprinted, keepFingerprinted, packedAssets } from "./packedAssets";

const code = "console.log('frontier');".repeat(200);
let dir: string, server: Server;
const get = (url: string, encoding: string) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
  http.get({ port: (server.address() as AddressInfo).port, path: url, headers: { "Accept-Encoding": encoding } }, (r) => { const parts: Buffer[] = []; r.on("data", (c) => parts.push(c)); r.on("end", () => resolve({ status: r.statusCode!, headers: r.headers, body: Buffer.concat(parts) })); }).on("error", reject);
});
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "assets-")); fs.mkdirSync(path.join(dir, "assets"));
  const put = (name: string, body: string | Buffer) => fs.writeFileSync(path.join(dir, name), body);
  put("assets/index-AbCd12_x.js", code); put("assets/index-AbCd12_x.js.br", brotliCompressSync(code)); put("assets/gone-AbCd12_x.js.br", "x"); put("assets/space_station.png", "png"); put("index.html", "<html>");
  const app = express(); app.use(packedAssets(dir)); app.use(express.static(dir, { setHeaders: keepFingerprinted }));
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  await get("/assets/none.js", "br"); fs.rmSync(path.join(dir, "assets/gone-AbCd12_x.js.br"));
});
afterAll(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe("built client files", () => {
  it("sends the ready-made compressed copy, the same content, kept for good", async () => {
    const r = await get("/assets/index-AbCd12_x.js", "gzip, br");
    expect(r.headers).toMatchObject({ "content-encoding": "br", "cache-control": "public, max-age=31536000, immutable" });
    expect(r.headers["content-type"]).toContain("javascript"); expect(r.headers.vary).toContain("Accept-Encoding");
    expect(brotliDecompressSync(r.body).toString()).toBe(code); expect(r.body.length).toBeLessThan(code.length / 10);
  });
  it("sends the plain file to a browser that cannot read it", async () => {
    const r = await get("/assets/index-AbCd12_x.js", "gzip");
    expect(r.headers["content-encoding"]).toBeUndefined(); expect(r.body.toString()).toBe(code); expect(r.headers["cache-control"]).toContain("immutable");
  });
  it("never keeps a page, a copied picture or a missing file", async () => {
    for (const url of ["/index.html", "/assets/space_station.png"]) expect((await get(url, "br")).headers["cache-control"]).toBe("public, max-age=0");
    const gone = await get("/assets/gone-AbCd12_x.js", "br");
    expect(gone.status).toBe(404); expect(gone.headers["cache-control"] ?? "").not.toContain("immutable"); expect(gone.headers["content-encoding"]).toBeUndefined();
  });
  it("cannot be led outside the folder", async () => { expect((await get("/assets/..%2f..%2findex-AbCd12_x.js", "br")).status).toBeGreaterThanOrEqual(400); });
  it("knows a fingerprint from an ordinary name", () => {
    expect(["index-Cpxl2C3q.js", "badge-gold-BXZlEjq-.png", "archetype-hypersonic-striker-_GGz62_F.png"].every(isFingerprinted)).toBe(true);
    expect(fs.readdirSync(path.resolve(__dirname, "../client/public/assets")).some(isFingerprinted)).toBe(false);
  });
});
