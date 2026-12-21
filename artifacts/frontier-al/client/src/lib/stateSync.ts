/**
 * The client's copy of the server's world, kept current with deltas. It holds
 * only what the server said, so optimistic edits to the query cache are undone
 * by the next fetch.
 */
import type { GameState } from "@shared/schema";
import {
  applyDelta, formatSince, unpackParcels,
  type Delta, type Snapshot, type SyncStamp, type World,
} from "@shared/stateSync";
import { apiRequest } from "./queryClient";
import { indexedDbWorldStore, readCachedWorld, writeCachedWorld } from "./worldCache";

let mirror: { sync: SyncStamp; state: GameState } | null = null;
let world: World | null = null;

export function resetStateSync(): void {
  mirror = null;
  world = null;
}

const origin = (): string => (typeof location !== "undefined" ? location.origin : "");
const persistent = indexedDbWorldStore();

/**
 * The static geography for this hash: memory, then the persistent cache, then the server.
 * A warm reload therefore transfers no world table. A new hash (the world changed) misses the
 * cache and fetches, and the cache keeps only the newest hash.
 */
async function loadWorld(hash: string): Promise<World> {
  if (world?.hash === hash) return world;
  const cached = persistent ? await readCachedWorld(persistent, origin(), hash) : null;
  if (cached) {
    world = cached;
    return world;
  }
  world = await (await apiRequest("GET", `/api/game/world?v=${hash}`)).json();
  if (persistent) void writeCachedWorld(persistent, origin(), world!);
  return world!;
}

function take(delta: Delta): GameState {
  const state = applyDelta(mirror!.state, delta);
  mirror = { sync: delta.sync, state };
  return state;
}

/** Whether a delta extends what we hold: same server run and viewer, no gap. */
function extends_(delta: Delta): boolean {
  return !!mirror && delta.sync.epoch === mirror.sync.epoch && delta.sync.viewer === mirror.sync.viewer
    && delta.from <= mirror.sync.version;
}

export async function fetchGameState(): Promise<GameState> {
  const since = mirror ? `&since=${encodeURIComponent(formatSince(mirror.sync))}` : "";
  const body: Snapshot | Delta | GameState =
    await (await apiRequest("GET", `/api/game/state?format=sync${since}`)).json();

  // A server without sync support answers with the whole state.
  if (!("kind" in body)) {
    mirror = null;
    return body;
  }
  if (body.kind === "delta") {
    if (extends_(body)) return body.sync.version >= mirror!.sync.version ? take(body) : mirror!.state;
    // Our copy was replaced while this was in flight: start again from a snapshot.
    mirror = null;
    return fetchGameState();
  }
  const fixed = await loadWorld(body.world);
  if (fixed.hash !== body.world) return fetchGameState();
  mirror = { sync: body.sync, state: { ...body.rest, parcels: unpackParcels(fixed, body.parcels) } };
  return mirror.state;
}

/** A pushed delta: the new state, "behind" if a fetch is needed, or null if old news. */
export function applyPushedDelta(delta: Delta): GameState | "behind" | null {
  if (mirror && delta.sync.epoch === mirror.sync.epoch && delta.sync.version <= mirror.sync.version) return null;
  return extends_(delta) ? take(delta) : "behind";
}

/** On connect or after a server restart: is there anything we have not seen? */
export function isBehind(head: { epoch: string; version: number }): boolean {
  return !mirror || head.epoch !== mirror.sync.epoch || head.version > mirror.sync.version;
}
