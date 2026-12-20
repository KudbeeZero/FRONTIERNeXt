/** The game state over HTTP: full (older clients), packed snapshot, or changes only. */
import type { Express, NextFunction, Request, Response } from "express";
import { parseSince } from "@shared/stateSync";
import { scopeGameStateFor } from "./stateScope";
import type { StateFeed } from "./stateFeed";

/** Anything but a read may change the world, whether or not its handler says so. */
export function markStaleOnWrite(feed: StateFeed) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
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

  app.get("/api/game/world", async (req, res) => {
    try {
      await feed.refresh();
      const world = feed.worldFile();
      // The address names the content, so a browser may keep it for good.
      res.setHeader("Cache-Control", req.query.v === world.hash ? "public, max-age=31536000, immutable" : "no-cache");
      res.json(world);
    } catch (error) {
      console.error("Error fetching world:", error);
      res.status(500).json({ error: "Failed to fetch world" });
    }
  });
}
