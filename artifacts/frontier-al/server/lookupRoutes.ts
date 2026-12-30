/** Single-record lookups. Each answers with no more than the state feed would tell the same viewer. */
import type { Express, Request } from "express";
import type { LandParcel, Player } from "@shared/schema";
import { parcelForViewer, playerForViewer } from "./stateScope";

export interface LookupDeps {
  getParcel(id: string): Promise<LandParcel | null | undefined>;
  getPlayer(id: string): Promise<Player | null | undefined>;
  /** Finds or creates the wallet's player and makes the one-time welcome grant. */
  enterByAddress(address: string): Promise<{ player: Player | null | undefined; welcomeBonus: boolean; welcomeBonusReason?: string }>;
}

export function registerLookupRoutes(app: Express, deps: LookupDeps, viewerOf: (req: Request) => string | null): void {
  app.get("/api/game/parcel/:id", async (req, res) => {
    try {
      const parcel = await deps.getParcel(String(req.params.id));
      if (!parcel) return res.status(404).json({ error: "Parcel not found" });
      res.json(parcelForViewer(parcel, viewerOf(req)));
    } catch {
      res.status(500).json({ error: "Failed to fetch parcel" });
    }
  });

  app.get("/api/game/player/:id", async (req, res) => {
    try {
      const player = await deps.getPlayer(String(req.params.id));
      if (!player) return res.status(404).json({ error: "Player not found" });
      res.json(playerForViewer(player, viewerOf(req)));
    } catch {
      res.status(500).json({ error: "Failed to fetch player" });
    }
  });

  /**
   * Wallet-based player lookup / auto-creation.
   * Called by the client immediately after a wallet connects.
   * Returns the existing player for that address, or creates a fresh one.
   * Also grants the 500 ASCEND welcome bonus on first login.
   */
  app.get("/api/game/player-by-address/:address", async (req, res) => {
    try {
      const address = String(req.params.address ?? "");
      if (!address) return res.status(400).json({ error: "Address is required" });
      const { player, welcomeBonus, welcomeBonusReason } = await deps.enterByAddress(address);
      res.json({ ...(player && playerForViewer(player, viewerOf(req))), welcomeBonus, welcomeBonusReason });
    } catch (error) {
      console.error("player-by-address error:", error);
      res.status(500).json({ error: "Failed to get or create player" });
    }
  });
}
