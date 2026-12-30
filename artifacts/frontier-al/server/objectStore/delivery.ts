/**
 * Sends browsers to object storage for the game's large files, when ASSET_ORIGIN is set. Removing the setting goes back at once.
 * The server's own copy stays the fallback: it answers whenever storage does not, or when a file is not exactly the listed one.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { RequestHandler } from "express";
import { parseManifest, type AssetEntry, type AssetManifest } from "./manifest";
import { sha256Hex } from "./sigv4";

const PROBE_MS = 30_000;

export interface Delivery { handler: RequestHandler; check(): Promise<boolean>; stop(): void; status(): { origin: string; version: string; files: number; working: boolean } }

export async function assetDelivery(o: { origin: string; manifest: AssetManifest; dir: string; /** The game's own address, which storage must allow (CORS). */ site?: string; fetch?: typeof fetch; probeMs?: number }): Promise<Delivery> {
  const origin = o.origin.replace(/\/$/, ""), listed = new Map<string, AssetEntry>(), ask = o.fetch ?? fetch;
  if (!/^https:\/\//.test(origin) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(origin)) throw new Error("ASSET_ORIGIN must be an https address");
  for (const f of o.manifest.files) {
    // A file built into this version but changed since the list was made must not be replaced by its older copy.
    const own = await readFile(path.join(o.dir, f.path)).catch(() => null);
    if (!own || sha256Hex(own) === f.sha256) listed.set(`/${f.path}`, f);
  }
  let working = false;
  const site = o.site ? new URL(o.site).origin : undefined;
  const probe = [...listed.values()].sort((a, b) => a.size - b.size)[0];
  const check = async () => {
    try {
      const r = probe && await ask(`${origin}/${probe.key}`, { signal: AbortSignal.timeout(3000), headers: site ? { origin: site } : {} });
      // Without this permission a browser fetches the picture and then refuses to use it on the planet.
      const allowed = r?.headers.get("access-control-allow-origin");
      working = !!r && r.ok && (allowed === "*" || (!!site && allowed === site)) && sha256Hex(Buffer.from(await r.arrayBuffer())) === probe.sha256;
    } catch { working = false; }
    return working;
  };
  await check();
  const timer = setInterval(() => void check(), o.probeMs ?? PROBE_MS);
  timer.unref();
  return {
    check, stop: () => clearInterval(timer),
    status: () => ({ origin, version: o.manifest.version, files: listed.size, working }),
    handler(req, res, next) {
      const f = working && (req.method === "GET" || req.method === "HEAD") ? listed.get(req.path) : undefined;
      // ?own=1 is how a page asks again after storage failed for it alone.
      if (!f || req.query.own !== undefined) return next();
      // The answer is short-lived, the file behind it is kept for good.
      res.setHeader("Cache-Control", "public, max-age=300");
      res.redirect(302, `${origin}/${f.key}`);
    },
  };
}

/** From the server's settings; null when ASSET_ORIGIN is not set. A bad list never stops the game: it serves its own files. */
export async function deliveryFromEnv(dir: string, env: Record<string, string | undefined> = process.env): Promise<Delivery | null> {
  if (!env.ASSET_ORIGIN) return null;
  try {
    const manifest = parseManifest(JSON.parse(await readFile(env.ASSET_MANIFEST ?? path.join(dir, "asset-manifest.json"), "utf8")));
    return await assetDelivery({ origin: env.ASSET_ORIGIN, manifest, dir, site: env.PUBLIC_BASE_URL });
  } catch (e) {
    console.error("[assets] object storage is not used:", e instanceof Error ? e.message.slice(0, 200) : "unknown fault");
    return null;
  }
}
