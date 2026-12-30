/**
 * A small S3 look-alike for tests and local use. It checks every signature with its own reading of the rules, not with sigv4.ts;
 * the AWS command line was run against it as an independent witness (docs/OBJECT_STORAGE.md).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

interface Stored { body: Buffer; headers: Record<string, string> }
export interface TestS3 { url: string; objects: Map<string, Stored>; requests: { method: string; path: string; status: number }[]; /** Answers for the next requests instead of real ones. */ faults: ("500" | "stall" | "cut")[]; /** Whether pages from other addresses may use the files. */ cors: boolean; close(): Promise<void> }

const mac = (k: string | Buffer, s: string) => createHmac("sha256", k).update(s, "utf8").digest();
const pct = (s: string) => [...Buffer.from(s, "utf8")].map((b) => (/[A-Za-z0-9\-_.~]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : "%" + b.toString(16).toUpperCase().padStart(2, "0"))).join("");

function allowed(req: http.IncomingMessage, body: Buffer, who: { keyId: string; secret: string }, now: number): boolean {
  const url = new URL(req.url!, "http://x"), q = url.searchParams, auth = req.headers.authorization, inLink = q.has("X-Amz-Signature");
  const m = auth?.match(/^AWS4-HMAC-SHA256 Credential=([^,]+),\s*SignedHeaders=([^,]+),\s*Signature=([0-9a-f]{64})$/);
  if (!m && !inLink) return false;
  const [credential, names, given] = m ? [m[1], m[2], m[3]] : [q.get("X-Amz-Credential")!, q.get("X-Amz-SignedHeaders")!, q.get("X-Amz-Signature")!];
  const [id, day, region, service, end] = credential.split("/"), date = m ? String(req.headers["x-amz-date"]) : q.get("X-Amz-Date")!;
  const at = Date.parse(date.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z"));
  if (id !== who.keyId || service !== "s3" || end !== "aws4_request" || !date.startsWith(day)) return false;
  if (now - at > (inLink ? Number(q.get("X-Amz-Expires")) * 1000 : 900_000)) return false;
  const hash = m ? String(req.headers["x-amz-content-sha256"]) : "UNSIGNED-PAYLOAD";
  if (/^[0-9a-f]{64}$/.test(hash) && createHash("sha256").update(body).digest("hex") !== hash) return false;
  const query = [...q].filter(([k]) => k !== "X-Amz-Signature").map(([k, v]) => pct(k) + "=" + pct(v)).sort().join("&");
  const canonical = [req.method, url.pathname.split("/").map((p) => pct(decodeURIComponent(p))).join("/"), query,
    ...names.split(";").map((n) => `${n}:${String(req.headers[n]).trim()}`), "", names, hash].join("\n");
  const text = ["AWS4-HMAC-SHA256", date, `${day}/${region}/s3/aws4_request`, createHash("sha256").update(canonical).digest("hex")].join("\n");
  return timingSafeEqual(mac(mac(mac(mac(mac("AWS4" + who.secret, day), region), "s3"), "aws4_request"), text), Buffer.from(given, "hex"));
}

/** Buckets whose name ends in "-public" can be read by anybody, with the headers a browser needs from another address. */
export async function startTestS3(who: { keyId: string; secret: string }, port = 0): Promise<TestS3> {
  const objects: TestS3["objects"] = new Map(), requests: TestS3["requests"] = [], faults: TestS3["faults"] = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks), at = decodeURIComponent(new URL(req.url!, "http://x").pathname), fault = faults.shift();
    const answer = (status: number, headers: Record<string, string> = {}, data?: Buffer) => { requests.push({ method: req.method!, path: at, status }); res.writeHead(status, headers).end(req.method === "HEAD" ? undefined : data); };
    if (fault === "500") return answer(500);
    if (fault === "stall") return;
    const open = /^\/[\w-]+-public\//.test(at) && (req.method === "GET" || req.method === "HEAD");
    if (!open && !allowed(req, body, who, Date.now())) return answer(403);
    if (req.method === "PUT") {
      const keep = Object.entries(req.headers).filter(([k]) => /^(content-type|cache-control|x-amz-meta-)/.test(k)).map(([k, v]) => [k, String(v)]);
      objects.set(at, { body, headers: Object.fromEntries(keep) });
      return answer(200, { etag: `"${createHash("md5").update(body).digest("hex")}"` });
    }
    const found = objects.get(at);
    if (!found) return answer(404);
    const headers = { ...found.headers, "content-length": String(found.body.length), ...(s3.cors ? { "access-control-allow-origin": "*" } : {}), etag: `"${createHash("md5").update(found.body).digest("hex")}"`, "last-modified": new Date().toUTCString() };
    if (fault === "cut" && req.method === "GET") { res.writeHead(200, headers); res.write(found.body.subarray(0, 1)); return void setTimeout(() => res.destroy(), 20); }
    answer(200, headers, found.body);
  });
  const s3 = { objects, requests, faults, cors: true } as TestS3;
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  return Object.assign(s3, { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) });
}
