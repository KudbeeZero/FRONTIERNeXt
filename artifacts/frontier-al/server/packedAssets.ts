/** The built client's files: compressed once when built, and kept by the browser for good when the name says what is inside. */
import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";

/** Built names end in a fingerprint of their content (index-Cpxl2C3q.js); files copied as they are do not. */
export const isFingerprinted = (file: string): boolean => /-[\w-]{8}\.\w+$/.test(path.basename(file));
export const KEEP = "public, max-age=31536000, immutable";

/** For express.static: everything else in dist/public is checked again on each visit, as before. */
export function keepFingerprinted(res: Response, file: string): void {
  if (path.basename(path.dirname(file)) === "assets" && isFingerprinted(file)) res.setHeader("Cache-Control", KEEP);
}

/** Answers with the ".br" copy the build left beside a script or style, if there is one and the browser reads it. */
export function packedAssets(distPath: string) {
  const dir = path.join(distPath, "assets");
  let ready: Set<string> | null = null;
  return (req: Request, res: Response, next: NextFunction) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || !req.path.startsWith("/assets/")) return next();
    ready ??= new Set(fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".br")) : []);
    const name = req.path.slice("/assets/".length);
    if (!ready.has(`${name}.br`) || !isFingerprinted(name)) return next();
    res.vary("Accept-Encoding");
    if (req.acceptsEncodings(["br"]) !== "br") return next();
    res.type(path.extname(name));
    res.setHeader("Content-Encoding", "br");
    res.setHeader("Cache-Control", KEEP);
    res.sendFile(`${name}.br`, { root: dir, cacheControl: false, acceptRanges: false }, (err) => {
      if (!err || res.headersSent) return;
      // The build was replaced meanwhile: go on without the compressed copy.
      res.removeHeader("Content-Encoding"); res.removeHeader("Cache-Control"); next();
    });
  };
}
