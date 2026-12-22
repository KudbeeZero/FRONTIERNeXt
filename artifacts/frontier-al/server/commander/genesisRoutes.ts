import type { Express, Request, Response } from "express";
import { z } from "zod";
import { canonicalArchetype, type Archetype } from "@shared/commanderGenesis";
import type { IStorage } from "../storage/interface";

export interface CommanderGenesisRouteDependencies {
  storage: IStorage;
  /** Resolve only a verified session identity; never accept owner identity from the request body. */
  playerIdForRequest(req: Request): string | null;
}

export interface CommanderGenesisRouteHandlers {
  read(req: Request, res: Response): Promise<unknown>;
  begin(req: Request, res: Response): Promise<unknown>;
}

const commanderIdSchema = z.string().uuid();
const beginSchema = z.object({ archetype: z.string().trim().min(1).max(32) }).strict();

function sendGenesisError(res: Response, error: unknown): void {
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
  };
}

export function registerCommanderGenesisRoutes(app: Express, deps: CommanderGenesisRouteDependencies): void {
  const handlers = createCommanderGenesisRouteHandlers(deps);
  app.get("/api/commanders/:commanderId/genesis", handlers.read);
  app.post("/api/commanders/:commanderId/genesis", handlers.begin);
}
