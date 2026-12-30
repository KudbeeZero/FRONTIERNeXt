/** The game state over HTTP: full (older clients), packed snapshot, or changes only. */
import type { Express, NextFunction, Request, Response } from "express";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import { parseSince, type World } from "@shared/stateSync";
import { scopeGameStateFor } from "./stateScope";
import type { StateFeed } from "./stateFeed";

/**
 * Writes that only store Commander chat (questions, answers, terminal preferences) and never change the
 * world. Marking the world stale for them would force a full reload of every plot on each question.
 * Paths are relative to the "/api" mount.
 */
const WORLD_NEUTRAL_WRITES = new Set(["/actions/commander/ask", "/actions/commander/prefs"]);

/** Anything but a read may change the world, whether or not its handler says so. */
export function markStaleOnWrite(feed: StateFeed) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS" && !WORLD_NEUTRAL_WRITES.has(req.path)) {
      feed.markStale();
      res.once("finish", () => feed.markStale());
    }
    next();
  };
}

export function registerStateRoutes(app: Express, feed: StateFeed, viewerOf: (req: Request) => string | null): void {
  app.get("/api/game/state", async (req, res) => {
    try {
      const state = await feed.refresh();
      const viewer = viewerOf(req);
      res.setHeader("Cache-Control", "private, no-cache");
      if (req.query.format !== "sync") return res.json(scopeGameStateFor(state, viewer));
      const since = parseSince(req.query.since);
      res.json((since && feed.delta(since, viewer)) || feed.snapshot(viewer));
    } catch (error) {
      console.error("Error fetching game state:", error);
      res.status(500).json({ error: "Failed to fetch game state" });
    }
  });

  /** The world file as sent, made once for each world. */
  let packed: { world: World; text: string; br: Promise<Buffer> } | null = null;
  const pack = (text: string) => promisify(brotliCompress)(text, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });

  app.get("/api/game/world", async (req, res) => {
    try {
      // The world file never changes while its name stays the same, so a known name needs no database read.
      if (feed.worldFile()?.hash !== req.query.v) await feed.refresh();
      const world = feed.worldFile()!;
      // A first visit does not know the name yet; the answer is then kept under its real name.
      if (req.query.v === "latest") { res.setHeader("Cache-Control", "no-store"); return res.redirect(302, `/api/game/world?v=${world.hash}`); }
      // The address names the content, so a browser may keep it for good.
      res.setHeader("Cache-Control", req.query.v === world.hash ? "public, max-age=31536000, immutable" : "no-cache");
      res.type("json").vary("Accept-Encoding");
      if (packed?.world !== world) { const text = JSON.stringify(world); packed = { world, text, br: pack(text) }; packed.br.catch(() => {}); }
      if (req.acceptsEncodings(["br"]) !== "br") return res.send(packed.text);
      const { br } = packed, body = await br;
      res.setHeader("Content-Encoding", "br");
      res.send(body);
    } catch (error) {
      console.error("Error fetching world:", error);
      res.status(500).json({ error: "Failed to fetch world" });
    }
  });
}
