/**
 * The timing workload, from dormant (no events) to 2,000 events in one window. SYNTHETIC. Each case is a `/3` input for the
 * engine and the same script for Frontier's functions. A case with no events is the game's lazy read: one settle().
 */
import { inputOf, script, type Script, type TimelineInput } from "./timeline";

export const TIMING_SEED = 11;
export const TIMING_EVENTS = [0, 2, 8, 32, 128, 512, 2000];
export const TIMING_HORIZONS = { "1h": 3_600_000, "24h": 86_400_000, "7d": 604_800_000, "30d": 2_592_000_000 } as const;
export const SEEDS_PER_CELL = 5;

export interface TimingCase { id: string; horizon: string; wanted: number; script: Script; input: TimelineInput }

export const TIMING_CASES: TimingCase[] = TIMING_EVENTS.flatMap((wanted, a) =>
  Object.entries(TIMING_HORIZONS).flatMap(([horizon, window], b) =>
    Array.from({ length: SEEDS_PER_CELL }, (_, k) => {
      const id = `t-${wanted}-${horizon}-${k}`;
      const s = script(k + 2, { id, seed: TIMING_SEED * 1_000_003 + a * 10_000 + b * 100 + k, window, wanted });
      return { id, horizon, wanted, script: s, input: inputOf(s) };
    })));
