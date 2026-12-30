/** The signed-in player's place in the first-game guide, kept on the server so it survives refreshes and restarts. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { applyGuideChange, readGuide, type GuideChange, type GuideProgress, type GuideStep } from "@shared/onboarding";
import { apiRequest } from "./queryClient";

/** The player id keeps one account's progress out of the next account's cache; "guide" is a private root (accountCache). */
export const guideQueryKey = (playerId: string | null | undefined) => ["guide", playerId ?? null] as const;

export function useGuideProgress(playerId: string | null | undefined) {
  return useQuery<GuideProgress>({
    queryKey: guideQueryKey(playerId),
    queryFn: async () => (await apiRequest("GET", "/api/onboarding")).json(),
    enabled: !!playerId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

/** What the screen shows at once, before the server has answered: the same rule the server applies. */
export function withChange(progress: GuideProgress, change: GuideChange): GuideProgress {
  const entries = [...progress.marks.map((m) => `guide:${m}`), ...(progress.status === "none" ? [] : [`guide:status=${progress.status}`])];
  return readGuide(applyGuideChange(entries, change));
}

export function useGuideChange(playerId: string | null | undefined) {
  const queryClient = useQueryClient();
  const key = guideQueryKey(playerId);
  return useMutation({
    // One at a time and in order, so a slow answer never overwrites a newer step.
    scope: { id: `guide-${playerId ?? ""}` },
    mutationFn: async (change: GuideChange) => (await (await apiRequest("POST", "/api/onboarding", change)).json()) as GuideProgress,
    retry: 2,
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<GuideProgress>(key, (old) => withChange(old ?? { status: "none", marks: [] }, change));
    },
    // Nothing to undo on failure: the player keeps their place on this screen, and the guide says it was not saved.
  });
}

// ── Opened from Help ────────────────────────────────────────────────────────────────────────────────────────────

export const OPEN_GUIDE_EVENT = "frontier:open-guide";
export interface OpenGuideDetail { fromStart: boolean }

export function openGuide(fromStart = false): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<OpenGuideDetail>(OPEN_GUIDE_EVENT, { detail: { fromStart } }));
}

/** Opens the campaign objectives card, also for players who hid it or never used the guide. */
export const OPEN_CAMPAIGN_EVENT = "frontier:open-campaign";
export function openCampaign(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_CAMPAIGN_EVENT));
}

// ── The control each objective points at ────────────────────────────────────────────────────────────────────────

/** Deepest first: the button itself when its window is open, otherwise the button that opens that window. */
export const GUIDE_TARGETS: Readonly<Partial<Record<GuideStep, readonly string[]>>> = {
  claim: ["button-claim-starter", "hud-base"],
  base: ["territory-advice", "hud-base"],
  resources: ["territory-resources", "hud-base"],
  headquarters: ["construction-progress", "button-build-headquarters", "hud-base"],
  mine: ["construction-progress", "button-build-mine", "hud-base"],
  collect: ["button-territory-collect", "hud-base"],
  commander: ["destination-nav", "rail-group-commander"],
  battle: ["rail-group-battle"],
  market: ["rail-group-market"],
};
