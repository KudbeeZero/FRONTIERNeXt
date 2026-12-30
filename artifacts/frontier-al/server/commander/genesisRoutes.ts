import type { Express, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { canonicalArchetype, type Archetype } from "@shared/commanderGenesis";
import { validateCommanderName } from "@shared/personalCommander";
import type { IStorage } from "../storage/interface";

export interface CommanderGenesisRouteDependencies {
  storage: IStorage;
  /** Resolve only a verified session identity; never accept owner identity from the request body. */
  playerIdForRequest(req: Request): string | null;
  /** Optional abuse limiter for the endpoints that write. */
  writeLimiter?: RequestHandler;
}

export interface CommanderGenesisRouteHandlers {
  read(req: Request, res: Response): Promise<unknown>;
  begin(req: Request, res: Response): Promise<unknown>;
  personalRead(req: Request, res: Response): Promise<unknown>;
  personalCreate(req: Request, res: Response): Promise<unknown>;
  personalRename(req: Request, res: Response): Promise<unknown>;
}

const nameBodySchema = z.object({ name: z.unknown() }).strict();

const commanderIdSchema = z.string().uuid();
const beginSchema = z.object({ archetype: z.string().trim().min(1).max(32) }).strict();

function sendGenesisError(res: Response, error: unknown): void {
  // A session left over from a game that was reset: say so, rather than that the action failed.
  if (error instanceof Error && error.message === "Player not found") {
    res.status(401).json({ error: "Your session ended. Reload the page and try again." });
    return;
  }
  if (error instanceof Error && error.message === "Commander not found") {
    res.status(404).json({ error: "Commander not found" });
    return;
  }
  // Never log a persisted row or driver error here; it may contain private seed bytes.
  console.error("[commander-genesis] request failed");
  res.status(500).json({ error: "Failed to process Commander Genesis" });
}

export function createCommanderGenesisRouteHandlers(deps: CommanderGenesisRouteDependencies): CommanderGenesisRouteHandlers {
  return {
    read: async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const playerId = deps.playerIdForRequest(req);
    if (!playerId) return res.status(401).json({ error: "Sign in to view Commander Genesis" });
    const parsedId = commanderIdSchema.safeParse(req.params.commanderId);
    if (!parsedId.success) return res.status(400).json({ error: "Invalid Commander id" });

    try {
      const profile = await deps.storage.getCommanderGenesis(playerId, parsedId.data);
      return profile
        ? res.json({ status: "seeded", profile })
        : res.json({ status: "unseeded", profile: null });
    } catch (error) {
      return sendGenesisError(res, error);
    }
    },

    begin: async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const playerId = deps.playerIdForRequest(req);
    if (!playerId) return res.status(401).json({ error: "Sign in to begin Commander Genesis" });
    const parsedId = commanderIdSchema.safeParse(req.params.commanderId);
    if (!parsedId.success) return res.status(400).json({ error: "Invalid Commander id" });
    const body = beginSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: "Choose one valid Commander doctrine" });
    let archetype: Archetype;
    try {
      archetype = canonicalArchetype(body.data.archetype);
    } catch {
      return res.status(400).json({ error: "Choose one valid Commander doctrine" });
    }

    try {
      const result = await deps.storage.beginCommanderGenesis(playerId, parsedId.data, archetype);
      return res.status(result.created ? 201 : 200).json({
        status: "seeded",
        created: result.created,
        profile: result.profile,
      });
    } catch (error) {
      return sendGenesisError(res, error);
    }
    },

    // ── The free personal Commander. Identity comes from the session only; there is no player id in the path or body. ──
    personalRead: async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      const playerId = deps.playerIdForRequest(req);
      if (!playerId) return res.status(401).json({ error: "Sign in to see your Commander" });
      try {
        const commander = await deps.storage.getPersonalCommander(playerId);
        return res.json(commander ? { status: "named", commander } : { status: "none", commander: null });
      } catch (error) {
        return sendGenesisError(res, error);
      }
    },

    personalCreate: async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      const playerId = deps.playerIdForRequest(req);
      if (!playerId) return res.status(401).json({ error: "Sign in to name your Commander" });
      const body = nameBodySchema.safeParse(req.body);
      const name = body.success ? validateCommanderName(body.data.name) : null;
      if (!name || !name.ok) return res.status(400).json({ error: name && !name.ok ? name.error : "Choose a name for your Commander." });
      try {
        const result = await deps.storage.createPersonalCommander(playerId, name.name);
        return res.status(result.created ? 201 : 200).json({ status: "named", created: result.created, commander: result.commander });
      } catch (error) {
        return sendGenesisError(res, error);
      }
    },

    personalRename: async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      const playerId = deps.playerIdForRequest(req);
      if (!playerId) return res.status(401).json({ error: "Sign in to rename your Commander" });
      const body = nameBodySchema.safeParse(req.body);
      const name = body.success ? validateCommanderName(body.data.name) : null;
      if (!name || !name.ok) return res.status(400).json({ error: name && !name.ok ? name.error : "Choose a name for your Commander." });
      try {
        const commander = await deps.storage.renamePersonalCommander(playerId, name.name);
        return res.json({ status: "named", commander });
      } catch (error) {
        if (error instanceof Error && error.message === "Personal Commander not found") return res.status(404).json({ error: "Name your Commander first" });
        return sendGenesisError(res, error);
      }
    },
  };
}

export function registerCommanderGenesisRoutes(app: Express, deps: CommanderGenesisRouteDependencies): void {
  const handlers = createCommanderGenesisRouteHandlers(deps);
  const write: RequestHandler[] = deps.writeLimiter ? [deps.writeLimiter] : [];
  app.get("/api/commanders/:commanderId/genesis", handlers.read);
  app.post("/api/commanders/:commanderId/genesis", ...write, handlers.begin);
  app.get("/api/personal-commander", handlers.personalRead);
  app.post("/api/personal-commander", ...write, handlers.personalCreate);
  app.patch("/api/personal-commander", ...write, handlers.personalRename);
}
