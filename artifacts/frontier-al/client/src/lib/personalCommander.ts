import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BASELINE_CONCURRENT_ATTACKS, NO_COMMANDER_MESSAGE, personalCommanderLockedMessage, type PersonalCommander } from "@shared/personalCommander";
import type { Battle } from "@shared/schema";
import { apiRequest } from "./queryClient";

/** What GET /api/personal-commander returns. "none" means the player has not named a Commander yet. */
export interface PersonalCommanderResponse {
  status: "named" | "none";
  commander: PersonalCommander | null;
}

/**
 * Cache key for the signed-in player's personal Commander. The server answers from the session; the player id in
 * the key keeps one player's Commander out of the next player's cache in the same browser.
 */
export const personalCommanderQueryKey = (playerId: string | null | undefined) => ["/api/personal-commander", playerId ?? null] as const;

/** The signed-in player's own personal Commander. Identity comes from the session, never from an id. */
export function usePersonalCommander(playerId: string | null | undefined, enabled = true) {
  return useQuery<PersonalCommanderResponse>({
    queryKey: personalCommanderQueryKey(playerId),
    queryFn: async () => (await apiRequest("GET", "/api/personal-commander")).json(),
    enabled: enabled && !!playerId,
    staleTime: 60_000,
    retry: false,
  });
}

/** Turn a failed request ("400: {"error":"..."}") into a sentence a player can act on. */
export function describeNamingError(error: unknown): string {
  const raw = error instanceof Error ? error.message : "";
  const json = raw.slice(raw.indexOf("{"));
  try {
    const parsed = JSON.parse(json) as { error?: unknown };
    if (typeof parsed.error === "string" && parsed.error.length > 0) return parsed.error;
  } catch {
    /* not a JSON error body */
  }
  if (/^401/.test(raw)) return "Your session ended. Reload the page and try again.";
  return "Your Commander could not be named just now. Nothing was lost; try again.";
}

export function useNamePersonalCommander(playerId: string | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      (await (await apiRequest("POST", "/api/personal-commander", { name })).json()) as PersonalCommanderResponse & { created: boolean },
    onSuccess: (result) => queryClient.setQueryData<PersonalCommanderResponse>(personalCommanderQueryKey(playerId), { status: "named", commander: result.commander }),
  });
}

export function useRenamePersonalCommander(playerId: string | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      (await (await apiRequest("PATCH", "/api/personal-commander", { name })).json()) as PersonalCommanderResponse,
    onSuccess: (result) => queryClient.setQueryData<PersonalCommanderResponse>(personalCommanderQueryKey(playerId), { status: "named", commander: result.commander }),
  });
}

// ── The ceremony is opened from several places (planner, panel, first visit) ──────────────────────────────────

export const NAME_COMMANDER_EVENT = "frontier:name-commander";

/** Ask the game layout to open the naming ceremony. A no-op outside a browser. */
export function requestCommanderNaming(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(NAME_COMMANDER_EVENT));
}

const deferKey = (playerId: string) => `frontier.commander-ceremony.deferred.${playerId}`;

/** A player who chose "Later" is not asked again on their own. Attacking still reminds them. */
export function isCeremonyDeferred(playerId: string, storage: Pick<Storage, "getItem"> | undefined = safeStorage()): boolean {
  try {
    return storage?.getItem(deferKey(playerId)) === "1";
  } catch {
    return false;
  }
}

export function deferCeremony(playerId: string, storage: Pick<Storage, "setItem"> | undefined = safeStorage()): void {
  try {
    storage?.setItem(deferKey(playerId), "1");
  } catch {
    /* private mode: the ceremony simply appears again next visit */
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

// ── Who leads an attack ─────────────────────────────────────────────────────────────────────────────────────────

export interface PersonalLead {
  /** Pending attacks this player has launched. A free player has no Officer, so every one of them counts. */
  activeBattles: number;
  maxConcurrent: number;
  /** "locked": still on the 12-hour deployment lock an Officer would have (server: personal_commanders.locked_until). */
  state: "available" | "maxed" | "locked";
  /** Time left on the deployment lock; 0 when ready. */
  lockRemainingMs: number;
}

/**
 * The personal Commander as the leader of an attack. It exists for a player who owns no Officer; the server
 * enforces the same single concurrent attack (BASELINE_CONCURRENT_ATTACKS), this only tells the player first.
 */
export function evaluatePersonalLead(playerId: string, battles: Battle[], lockedUntil?: number | null, now: number = Date.now()): PersonalLead {
  const activeBattles = battles.filter((battle) => battle.attackerId === playerId && battle.status === "pending").length;
  const lockRemainingMs = lockedUntil && lockedUntil > now ? lockedUntil - now : 0;
  return {
    activeBattles,
    maxConcurrent: BASELINE_CONCURRENT_ATTACKS,
    state: activeBattles >= BASELINE_CONCURRENT_ATTACKS ? "maxed" : lockRemainingMs > 0 ? "locked" : "available",
    lockRemainingMs,
  };
}

export type AttackReadiness =
  | { kind: "officer" }
  | { kind: "personal"; lead: PersonalLead }
  | { kind: "needs_naming" }
  /** The answer has not arrived (or failed). Not the same as having none. */
  | { kind: "unknown" };

/** Which kind of leader an attack would use right now. Officers keep their own selection and limits. */
export function attackReadiness(input: {
  officerCount: number;
  personalCommander: PersonalCommander | null | undefined;
  playerId: string;
  battles: Battle[];
  now?: number;
}): AttackReadiness {
  if (input.officerCount > 0) return { kind: "officer" };
  if (input.personalCommander) {
    return { kind: "personal", lead: evaluatePersonalLead(input.playerId, input.battles, input.personalCommander.lockedUntil, input.now) };
  }
  return { kind: input.personalCommander === undefined ? "unknown" : "needs_naming" };
}

export interface StrikeLeaderStatus {
  state: "officer" | "officers_locked" | "ready" | "regrouping" | "needs_naming" | "unknown";
  canStrike: boolean;
  /** Time left on the personal Commander's deployment lock; 0 otherwise. */
  remainingMs: number;
  label: string;
}

/**
 * Who would lead a sub-parcel strike, shown before the player submits. Officers keep their own rules; a player with
 * none is led by their personal Commander, which shares the Officer 12-hour deployment lock (the server enforces it
 * and answers with the same sentence).
 */
export function strikeLeaderStatus(input: {
  officerCount: number;
  officersLocked: boolean;
  personalCommander: PersonalCommander | null | undefined;
  now: number;
}): StrikeLeaderStatus {
  if (input.officerCount > 0) {
    return input.officersLocked
      ? { state: "officers_locked", canStrike: false, remainingMs: 0, label: "All Officers are deployed" }
      : { state: "officer", canStrike: true, remainingMs: 0, label: "Your Officer leads this strike" };
  }
  const commander = input.personalCommander;
  if (commander === undefined) return { state: "unknown", canStrike: false, remainingMs: 0, label: "Reaching your commander…" };
  if (!commander) return { state: "needs_naming", canStrike: false, remainingMs: 0, label: NO_COMMANDER_MESSAGE };
  const remainingMs = commander.lockedUntil && commander.lockedUntil > input.now ? commander.lockedUntil - input.now : 0;
  if (remainingMs > 0) {
    return { state: "regrouping", canStrike: false, remainingMs, label: personalCommanderLockedMessage(commander.lockedUntil!, input.now) };
  }
  return { state: "ready", canStrike: true, remainingMs: 0, label: `${commander.name} leads this strike` };
}
