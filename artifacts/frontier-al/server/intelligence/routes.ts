/**
 * Read-only intelligence routes. Every route is player-scoped by the verified session token:
 * the viewer is taken from `getAuth(req)` and never from a query parameter, so no caller can ask
 * for another player's briefing by naming them.
 */
import type { Express, Request, Response } from "express";
import { getAuth } from "../auth";
import { storage } from "../storage";
import { buildCommanderBriefing, parseSinceHours, HOUR_MS } from "./commanderBriefing";

export function registerIntelligenceRoutes(app: Express): void {
  app.get("/api/intelligence/commander-briefing", async (req: Request, res: Response) => {
    const auth = getAuth(req);
    if (!auth) return res.status(401).json({ error: "Sign in to read your Commander briefing" });

    const sinceHours = parseSinceHours(req.query.sinceHours);
    try {
      const state = await storage.getGameState();
      const now = Date.now();
      res.set("Cache-Control", "no-store");
      return res.json(
        buildCommanderBriefing({ state, viewerId: auth.playerId, now, since: now - sinceHours * HOUR_MS }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/no player record/.test(message)) {
        return res.status(404).json({ error: "No player record for this session" });
      }
      console.error("[intelligence] commander briefing failed:", message);
      return res.status(500).json({ error: "Failed to build the Commander briefing" });
    }
  });
}
