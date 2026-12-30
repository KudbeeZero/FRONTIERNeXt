// ── Per-viewer game-state scoping (fog of war / EPI protection) ───────────────
//
// The full GameState contains off-chain economic intelligence that must not be
// handed wholesale to every client: per-parcel stored resources (the "which
// plots hold the most tokens" signal) and every player's spendable balances.
//
// scopeGameStateFor() returns a view tailored to one viewer:
//   • the viewer's OWN parcels/player keep full detail (they need it to play)
//   • all other parcels have their stored resources zeroed
//   • other human players have their spendable balances zeroed
//   • other human players' collections are left out of the event feed
//   • battles the viewer took no part in lose troops, spending, officer and haul (battlefront/disclosure.ts)
//   • AI players are left intact — their economy is public game challenge, not
//     user EPI, and several panels (War Room / Factions) surface it
//
// Sanctioned target intel (e.g. top attackable parcels) still flows through the
// dedicated, rate-limited REST endpoint — this only removes the uncontrolled
// firehose over the WebSocket and /api/game/state.

import type { GameEvent, GameState, LandParcel, Player } from "@shared/schema";
import { battleEventForViewer, battleForViewer } from "./battlefront/disclosure";

export function redactParcelResources(p: LandParcel): LandParcel {
  return {
    ...p,
    ironStored: 0,
    fuelStored: 0,
    crystalStored: 0,
    ascendAccumulated: 0,
    ascendPerDay: 0,
  };
}

export function redactPlayerEconomics(p: Player): Player {
  const r: Player = {
    ...p,
    iron: 0,
    fuel: 0,
    crystal: 0,
    ascend: 0,
    testnetProgress: [],
  };
  // Only touch optional fields that are actually present so the shape is stable.
  if (p.treasury !== undefined) r.treasury = 0;
  if (p.xenoriteVault !== undefined) r.xenoriteVault = 0;
  if (p.voidShardVault !== undefined) r.voidShardVault = 0;
  if (p.plasmaCoreVault !== undefined) r.plasmaCoreVault = 0;
  if (p.darkMatterVault !== undefined) r.darkMatterVault = 0;
  if (p.lootBoxes !== undefined) r.lootBoxes = [];
  return r;
}

/** One player as this viewer may see them: the rule of the state feed, for the single-record lookups. */
export function playerForViewer<T extends Player>(p: T, viewerPlayerId: string | null): T {
  return p.id === viewerPlayerId || p.isAI ? p : (redactPlayerEconomics(p) as T);
}

/** One plot as this viewer may see it: only its owner is told what is stored there. */
export function parcelForViewer(p: LandParcel, viewerPlayerId: string | null): LandParcel {
  return viewerPlayerId && p.ownerId === viewerPlayerId ? p : redactParcelResources(p);
}

/** A human's collection says how much they stored, so only they are told. AI collections are public, like their stores. */
export function scopeEvents(full: GameState, viewerPlayerId: string | null): GameEvent[] {
  const ai = new Set(full.players.filter((p) => p.isAI).map((p) => p.id));
  const battles = new Map(full.battles.map((b) => [b.id, b]));
  return full.events.filter((e) => e.type !== "mine" || e.playerId === viewerPlayerId || ai.has(e.playerId))
    .map((e) => (e.type === "battle_resolved" ? battleEventForViewer(e, e.battleId ? battles.get(e.battleId) : undefined, viewerPlayerId) : e));
}

/**
 * Produce a viewer-scoped copy of the game state. Pass `null` for an
 * unauthenticated viewer (everything economic is redacted).
 */
export function scopeGameStateFor(full: GameState, viewerPlayerId: string | null): GameState {
  return {
    ...full,
    parcels: full.parcels.map((p) =>
      viewerPlayerId && p.ownerId === viewerPlayerId ? p : redactParcelResources(p),
    ),
    players: full.players.map((p) =>
      p.id === viewerPlayerId || p.isAI ? p : redactPlayerEconomics(p),
    ),
    battles: full.battles.map((b) => battleForViewer(b, viewerPlayerId)),
    events: scopeEvents(full, viewerPlayerId),
  };
}
