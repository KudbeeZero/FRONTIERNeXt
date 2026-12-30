import type { Express, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { GUIDE_MARKS, readGuide } from "@shared/onboarding";
import type { IStorage } from "../storage/interface";

export interface OnboardingRouteDependencies {
  storage: Pick<IStorage, "getPassedCourses" | "updateGuide">;
  /** Resolve only a verified session identity; never accept a player id from the request. */
  playerIdForRequest(req: Request): string | null;
  writeLimiter?: RequestHandler;
}

const changeSchema = z.union([
  z.object({ mark: z.enum(GUIDE_MARKS) }).strict(),
  z.object({ status: z.enum(["active", "paused", "finished"]) }).strict(),
  z.object({ restart: z.literal(true) }).strict(),
]);

/** Where the signed-in player is in the first-game guide. Reading and writing it changes nothing in the game. */
export function registerOnboardingRoutes(app: Express, deps: OnboardingRouteDependencies): void {
  const as = (run: (playerId: string, req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const playerId = deps.playerIdForRequest(req);
    if (!playerId) return res.status(401).json({ error: "Sign in to use the guide" });
    try {
      return await run(playerId, req, res);
    } catch (error) {
      if (error instanceof Error && error.message === "Player not found") return res.status(404).json({ error: "Player not found" });
      console.error("[onboarding] request failed:", error instanceof Error ? error.message : error);
      return res.status(500).json({ error: "Guide progress is not available right now" });
    }
  };

  app.get("/api/onboarding", as(async (playerId, _req, res) => res.json(readGuide(await deps.storage.getPassedCourses(playerId)))));

  app.post("/api/onboarding", ...(deps.writeLimiter ? [deps.writeLimiter] : []), as(async (playerId, req, res) => {
    const change = changeSchema.safeParse(req.body);
    if (!change.success) return res.status(400).json({ error: "Unknown guide step" });
    return res.json(await deps.storage.updateGuide(playerId, change.data));
  }));
}
