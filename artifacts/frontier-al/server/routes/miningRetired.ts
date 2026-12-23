/**
 * server/routes/miningRetired.ts
 *
 * POST /api/actions/mine is retired for human players: mining, rare drops and
 * production upgrades are done from the base (Base Management → Collect production,
 * see shared/baseRewards.ts). The handler touches no storage. AI factions are not
 * affected: they mine through `storage.mineResources` directly (ai-engine), not HTTP.
 * Resources already stored on plots stay claimable through /api/actions/collect.
 */
import type { Request, Response } from "express";

export const MINING_MOVED_TO_BASE = "MINING_MOVED_TO_BASE";

export function mineRetiredHandler(_req: Request, res: Response): void {
  res.status(410).json({
    code: MINING_MOVED_TO_BASE,
    error: "Plot mining moved to your base. Open Base Management and collect production there.",
  });
}
