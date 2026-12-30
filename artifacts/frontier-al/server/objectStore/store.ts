/**
 * Large files (pictures, sound, models, finished replays), never game state. One interface, two places: a folder on this computer, or any
 * S3-compatible service. Server only: nothing here may be imported by the client, and no error carries a credential.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { presignGet, sha256Hex, signHeaders, type Credentials } from "./sigv4";

export interface PutOptions { contentType: string; cacheControl: string }
export interface ObjectInfo { size: number; sha256: string | null; contentType: string | null }
export interface ObjectStore {
  readonly kind: "folder" | "s3";
  put(key: string, body: Buffer, options: PutOptions): Promise<void>;
  /** null: there is no such object. With `sha256`, content that differs is an error, never returned. */
  get(key: string, sha256?: string): Promise<Buffer | null>;
  head(key: string): Promise<ObjectInfo | null>;
  /** A link for one private object, for at most an hour; null where links do not exist (a folder). */
  link(key: string, seconds: number): string | null;
}

export class ObjectStoreError extends Error { name = "ObjectStoreError"; }
export class CorruptObjectError extends ObjectStoreError { name = "CorruptObjectError"; }

export function checkKey(key: string): string {
  if (!/^[\w-][\w.@-]*(\/[\w-][\w.@-]*)*$/.test(key) || key.length > 512) throw new ObjectStoreError("not a valid object name");
  return key;
}
function intact(key: string, body: Buffer, sha256?: string): Buffer {
  if (sha256 && sha256Hex(body) !== sha256) throw new CorruptObjectError(`the content of ${key} is not what was stored`);
  return body;
}

export class FolderStore implements ObjectStore {
  readonly kind = "folder";
  constructor(private readonly root: string) {}
  private file = (key: string) => path.join(this.root, ...checkKey(key).split("/"));
  async put(key: string, body: Buffer, options: PutOptions): Promise<void> {
    const file = this.file(key), part = `${file}.${randomUUID()}.part`;
    await mkdir(path.dirname(file), { recursive: true });
    try {
      // Complete or absent: a reader never sees half a file.
      await writeFile(part, body);
      await writeFile(`${file}.meta`, JSON.stringify({ ...options, sha256: sha256Hex(body) }));
      await rename(part, file);
    } finally { await rm(part, { force: true }); }
  }
  async get(key: string, sha256?: string): Promise<Buffer | null> {
    const body = await readFile(this.file(key)).catch(absent);
    return body && intact(key, body, sha256);
  }
  async head(key: string): Promise<ObjectInfo | null> {
    const file = this.file(key), found = await stat(file).catch(absent);
    if (!found) return null;
    const meta = JSON.parse((await readFile(`${file}.meta`, "utf8").catch(absent)) ?? "{}");
    return { size: found.size, sha256: meta.sha256 ?? null, contentType: meta.contentType ?? null };
  }
  link() { return null; }
}
const absent = (e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return null; throw e; };

export interface S3Options { endpoint: string; region: string; bucket: string; credentials: Credentials; timeoutMs?: number; tries?: number; pauseMs?: number }

export class S3Store implements ObjectStore {
  readonly kind = "s3";
  constructor(private readonly o: S3Options) {}
  /** Bucket in the path: understood by Tigris, R2, B2, S3 and MinIO alike. */
  private url = (key: string) => new URL(`${this.o.endpoint.replace(/\/$/, "")}/${this.o.bucket}/${checkKey(key)}`);

  private async send(method: "GET" | "HEAD" | "PUT", key: string, body?: Buffer, headers: Record<string, string> = {}): Promise<{ status: number; headers: Headers; body: Buffer }> {
    const { tries = 3, timeoutMs = 15_000, pauseMs = 200 } = this.o, url = this.url(key), payloadHash = sha256Hex(body ?? "");
    let problem = "";
    for (let n = 1; n <= tries; n++) {
      if (n > 1) await new Promise((r) => setTimeout(r, pauseMs * 2 ** (n - 2) * (1 + Math.random())));
      try {
        const signed = signHeaders({ method, url, headers, payloadHash, region: this.o.region, now: new Date() }, this.o.credentials);
        const r = await fetch(url, { method, headers: signed, body: body as BodyInit | undefined, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
        // The time limit covers the body too: a stalled download counts as a failed try.
        const got = Buffer.from(await r.arrayBuffer());
        if (r.status < 500 && r.status !== 429) return { status: r.status, headers: r.headers, body: got };
        problem = `status ${r.status}`;
      } catch (e) { problem = e instanceof Error ? e.name : "no answer"; }
    }
    throw new ObjectStoreError(`${method} ${key}: ${problem} after ${tries} tries`);
  }
  private refuse(method: string, key: string, status: number): never { throw new ObjectStoreError(`${method} ${key}: refused with status ${status}`); }

  async put(key: string, body: Buffer, options: PutOptions): Promise<void> {
    const r = await this.send("PUT", key, body, { "content-type": options.contentType, "cache-control": options.cacheControl, "x-amz-meta-sha256": sha256Hex(body) });
    if (r.status !== 200) this.refuse("PUT", key, r.status);
  }
  async get(key: string, sha256?: string): Promise<Buffer | null> {
    const r = await this.send("GET", key);
    if (r.status === 404) return null;
    if (r.status !== 200) this.refuse("GET", key, r.status);
    return intact(key, r.body, sha256);
  }
  async head(key: string): Promise<ObjectInfo | null> {
    const r = await this.send("HEAD", key);
    if (r.status === 404) return null;
    if (r.status !== 200) this.refuse("HEAD", key, r.status);
    return { size: Number(r.headers.get("content-length")), sha256: r.headers.get("x-amz-meta-sha256"), contentType: r.headers.get("content-type") };
  }
  link(key: string, seconds: number): string {
    return presignGet(this.url(key), this.o.region, Math.min(Math.max(1, Math.floor(seconds)), 3600), new Date(), this.o.credentials).toString();
  }
}
