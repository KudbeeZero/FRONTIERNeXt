/**
 * Read-only intelligence routes. Every route is player-scoped by the verified session token:
 * the viewer is taken from `getAuth(req)` and never from a query parameter, so no caller can ask
 * for another player's briefing by naming them.
 */
import type { Express, Request, Response } from "express";
import { getAuth } from "../auth";
import { storage } from "../storage";
import { buildCommanderBriefing, parseSinceHours, HOUR_MS, DEFAULT_SINCE_MS } from "./commanderBriefing";
import { answerCommanderQuestion, COMMANDER_QUESTIONS, questionFromText, type CommanderQuestion } from "./commanderAnswers";

export function registerIntelligenceRoutes(app: Express): void {
  registerCommanderAnswerRoute(app);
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

/** The shared answer service: one of the six questions, by id or by free text. Read-only. */
function registerCommanderAnswerRoute(app: Express): void {
  app.get("/api/intelligence/commander-answer", async (req: Request, res: Response) => {
    const auth = getAuth(req);
    if (!auth) return res.status(401).json({ error: "Sign in to ask your Commander" });

    const byId = typeof req.query.question === "string" && (COMMANDER_QUESTIONS as readonly string[]).includes(req.query.question)
      ? (req.query.question as CommanderQuestion)
      : null;
    const fromText = typeof req.query.text === "string" ? questionFromText(req.query.text) : null;
    const question = byId ?? fromText;
    if (!question) {
      return res.status(400).json({ error: "Unknown question", supported: COMMANDER_QUESTIONS });
    }

    try {
      const state = await storage.getGameState();
      const now = Date.now();
      res.set("Cache-Control", "no-store");
      return res.json(
        answerCommanderQuestion({ state, viewerId: auth.playerId, question, now, since: now - DEFAULT_SINCE_MS }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/no player record/.test(message)) return res.status(404).json({ error: "No player record for this session" });
      console.error("[intelligence] commander answer failed:", message);
      return res.status(500).json({ error: "Failed to answer" });
    }
  });
}
