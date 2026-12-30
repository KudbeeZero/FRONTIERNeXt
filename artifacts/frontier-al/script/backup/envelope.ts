/**
 * Sealing with a lock that cannot open: the daily job holds only the public half of a key pair, so whoever takes over the job, its
 * computer or the storage still cannot read a single copy. Only the private half, which stays with the owner, opens them.
 * X25519 with a fresh key for every copy, HKDF-SHA-256, AES-256-GCM.
 */
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import type { Label } from "./vault";

const MAGIC = Buffer.from("FRBK2\n"), HEAD = MAGIC.length + 32, SPKI = Buffer.from("302a300506032b656e032100", "hex");
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const raw = (k: KeyObject) => (k.export({ type: "spki", format: "der" }) as Buffer).subarray(-32);
const publicOf = (b: Buffer) => createPublicKey({ key: Buffer.concat([SPKI, b]), type: "spki", format: "der" });
const secretOf = (mine: KeyObject, theirs: KeyObject, head: Buffer) => Buffer.from(hkdfSync("sha256", diffieHellman({ privateKey: mine, publicKey: theirs }), head, "frontier backup", 32));

/** Writes the private half to a new file and returns the public half, one line of text. Never overwrites: the old copies would be lost. */
export async function newPair(privateFile: string): Promise<string> {
  const { privateKey, publicKey } = generateKeyPairSync("x25519"), h = await open(privateFile, "wx", 0o600);
  try { await h.writeFile(privateKey.export({ type: "pkcs8", format: "pem" }) as string); } finally { await h.close(); }
  return `frbk-pub:${raw(publicKey).toString("base64")}`;
}
export function lockFrom(text: string): KeyObject {
  const m = /^frbk-pub:([A-Za-z0-9+/]{43}=)$/.exec(text.trim()); if (!m) throw new Error("this is not a public backup key");
  return publicOf(Buffer.from(m[1], "base64"));
}
export async function openerFrom(privateFile: string): Promise<KeyObject> {
  try { const k = createPrivateKey(await readFile(privateFile)); if (k.asymmetricKeyType === "x25519") return k; } catch { /* said below, without the content */ }
  throw new Error("the file does not hold a private backup key");
}
export function sealFor(lock: KeyObject, dump: Buffer, about: Omit<Label, "sha256" | "bytes">): Buffer {
  if (dump.subarray(0, 5).toString("latin1") !== "PGDMP") throw new Error("this is not a PostgreSQL copy in custom format");
  if (!Number.isFinite(Date.parse(about.takenAt))) throw new Error("no valid time");
  const once = generateKeyPairSync("x25519"), head = Buffer.concat([MAGIC, raw(once.publicKey)]), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", secretOf(once.privateKey, lock, head), iv);
  const label = Buffer.from(JSON.stringify({ ...about, sha256: sha(dump), bytes: dump.length } satisfies Label)), size = Buffer.alloc(4); size.writeUInt32BE(label.length); c.setAAD(head);
  const body = Buffer.concat([c.update(size), c.update(label), c.update(dump), c.final()]);
  return Buffer.concat([head, iv, c.getAuthTag(), body]);
}
export function openWith(key: KeyObject, file: Buffer): { label: Label; dump: Buffer } {
  if (file.length < HEAD + 32 || !file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("not a sealed copy of this kind");
  const head = file.subarray(0, HEAD), d = createDecipheriv("aes-256-gcm", secretOf(key, publicOf(Buffer.from(head.subarray(MAGIC.length))), head), file.subarray(HEAD, HEAD + 12)); d.setAAD(head); d.setAuthTag(file.subarray(HEAD + 12, HEAD + 28));
  let inside: Buffer; try { inside = Buffer.concat([d.update(file.subarray(HEAD + 28)), d.final()]); } catch { throw new Error("wrong key, or the file was damaged or changed"); }
  const n = inside.readUInt32BE(0), label = JSON.parse(inside.subarray(4, 4 + n).toString("utf8")) as Label, dump = inside.subarray(4 + n);
  if (sha(dump) !== label.sha256 || dump.length !== label.bytes) throw new Error("the copy inside does not match its label");
  return { label, dump };
}
