/** AWS Signature Version 4, the way every S3-compatible provider checks a request. Pure: the caller passes the time. */
import { createHash, createHmac } from "node:crypto";

export interface Credentials { keyId: string; secret: string }
export interface Signable { method: string; url: URL; headers?: Record<string, string>; payloadHash: string; region: string; now: Date }

export const sha256Hex = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
/** RFC 3986: encodeURIComponent leaves !'()* alone, S3 does not. */
const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function parts({ method, url, headers = {}, payloadHash, region, now }: Signable, query: [string, string][]) {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, ""), scope = `${stamp.slice(0, 8)}/${region}/s3/aws4_request`;
  const all = Object.entries({ ...headers, host: url.host }).map(([k, v]) => [k.toLowerCase(), v.trim().replace(/ +/g, " ")] as const).sort(([a], [b]) => (a < b ? -1 : 1));
  const signed = all.map(([k]) => k).join(";");
  return {
    stamp, scope, signed,
    signature(secret: string, q = query) {
      const path = url.pathname.split("/").map((p) => encode(decodeURIComponent(p))).join("/");
      const sorted = q.map(([k, v]) => `${encode(k)}=${encode(v)}`).sort().join("&");
      const request = [method, path, sorted, ...all.map(([k, v]) => `${k}:${v}`), "", signed, payloadHash].join("\n");
      const key = [region, "s3", "aws4_request"].reduce<Buffer>((k, p) => hmac(k, p), hmac(`AWS4${secret}`, stamp.slice(0, 8)));
      return hmac(key, ["AWS4-HMAC-SHA256", stamp, scope, sha256Hex(request)].join("\n")).toString("hex");
    },
  };
}

/** The headers to send, the authorization among them. */
export function signHeaders(req: Signable, who: Credentials): Record<string, string> {
  const stamp = req.now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const headers = { ...req.headers, "x-amz-content-sha256": req.payloadHash, "x-amz-date": stamp };
  const p = parts({ ...req, headers }, [...req.url.searchParams]);
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${who.keyId}/${p.scope},SignedHeaders=${p.signed},Signature=${p.signature(who.secret)}` };
}

/** A link that reads one private object for a limited time, without credentials in it. */
export function presignGet(url: URL, region: string, seconds: number, now: Date, who: Credentials): URL {
  const p = parts({ method: "GET", url, payloadHash: "UNSIGNED-PAYLOAD", region, now }, []);
  const out = new URL(url);
  for (const [k, v] of [["X-Amz-Algorithm", "AWS4-HMAC-SHA256"], ["X-Amz-Credential", `${who.keyId}/${p.scope}`], ["X-Amz-Date", p.stamp], ["X-Amz-Expires", String(seconds)], ["X-Amz-SignedHeaders", p.signed]]) out.searchParams.set(k, v);
  out.searchParams.set("X-Amz-Signature", p.signature(who.secret, [...out.searchParams]));
  return out;
}
