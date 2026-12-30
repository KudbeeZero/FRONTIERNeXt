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

let mirror: { sync: SyncStamp; state: GameState } | null = null;
let world: World | null = null;

export function resetStateSync(): void {
  mirror = null;
  world = null;
}

/** The server gets this long to start answering, and the whole download this long to finish. */
const ANSWER_MS = 8_000, DOWNLOAD_MS = 45_000;

/** GET that ends when the caller leaves, or when the server hangs: a page can then offer a retry instead of loading for ever. */
async function getJson<T>(url: string, until: number, caller?: AbortSignal): Promise<T> {
  const late = "The game took too long to load.", left = until - Date.now();
  if (left <= 0) throw new Error(late);
  const request = new AbortController();
  const leave = () => request.abort(caller!.reason);
  const giveUp = (ms: number, why: string) => setTimeout(() => request.abort(new Error(why)), ms);
  if (caller?.aborted) leave();
  caller?.addEventListener("abort", leave);
  const total = giveUp(left, late);
  const answer = giveUp(ANSWER_MS, "The game server did not answer.");
  try {
    const res = await apiRequest("GET", url, undefined, { signal: request.signal });
    clearTimeout(answer);
    return await res.json();
  } finally {
    clearTimeout(answer);
    clearTimeout(total);
    caller?.removeEventListener("abort", leave);
  }
}

/** The name of the last world file, so the next visit can ask for it at once. It says nothing about the player. */
const WORLD_KEY = "frontier.world";
const remembered = () => { try { return localStorage.getItem(WORLD_KEY); } catch { return null; } };

/** Asks for the world file without waiting to be told its name. Whatever goes wrong, the name decides later. */
const guessWorld = (until: number, signal?: AbortSignal) =>
  getJson<World>(`/api/game/world?v=${encodeURIComponent(remembered() ?? "latest")}`, until, signal).catch(() => null);

async function loadWorld(hash: string, until: number, signal?: AbortSignal): Promise<World> {
  if (world?.hash !== hash) {
    world = await getJson<World>(`/api/game/world?v=${hash}`, until, signal);
  }
  try { if (remembered() !== world!.hash) localStorage.setItem(WORLD_KEY, world!.hash); } catch { /* storage unavailable */ }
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

/** One limit covers the whole load, however often it has to start over. */
export const fetchGameState = (query?: { signal?: AbortSignal }): Promise<GameState> => load(Date.now() + DOWNLOAD_MS, query?.signal);

async function load(until: number, signal?: AbortSignal): Promise<GameState> {
  const guess = mirror || world ? null : guessWorld(until, signal);
  const since = mirror ? `&since=${encodeURIComponent(formatSince(mirror.sync))}` : "";
  const body = await getJson<Snapshot | Delta | GameState>(`/api/game/state?format=sync${since}`, until, signal);

  // A server without sync support answers with the whole state.
  if (!("kind" in body)) {
    mirror = null;
    return body;
  }
  if (body.kind === "delta") {
    if (extends_(body)) return body.sync.version >= mirror!.sync.version ? take(body) : mirror!.state;
    // Our copy was replaced while this was in flight: start again from a snapshot.
    mirror = null;
    return load(until, signal);
  }
  const early = await guess;
  if (early?.hash === body.world) world = early;
  const fixed = await loadWorld(body.world, until, signal);
  if (fixed.hash !== body.world) return load(until, signal);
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
