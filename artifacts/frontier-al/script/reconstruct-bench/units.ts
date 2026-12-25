/**
 * Why a case cannot be written in the current engine input (integer micro-units per day), decided in exact arithmetic.
 * Nothing is rounded to make a case fit.
 */
import { ratesPerMinute, TERRITORY_RESOURCES, type TerritoryResource } from "@shared/territory";
import { engineInput, exactMicro, type LabExperiment } from "../../server/continuumLab/engineAdapter";
import { R, mul, rat, toText } from "./exact";
import { exactRates } from "./oracle";

export type UnitCause =
  /** The rules' value is a whole number of micro-units per day; float64 arithmetic in ratesPerMinute() is not. */
  | "float-noise"
  /** A terminating decimal that needs a finer scale than micro-units per day. */
  | "finer-scale"
  /** No terminating decimal at any scale: only a rational holds it. */
  | "non-terminating";

const MICRO_PER_DAY = rat(1440n * 1_000_000n);
function terminating(a: R): boolean {
  let d = a.d;
  for (const p of [2n, 5n]) while (d % p === 0n) d /= p;
  return d === 1n;
}
export const causeOf = (exactPerMinute: R): UnitCause => {
  const perDay = mul(exactPerMinute, MICRO_PER_DAY);
  return perDay.d === 1n ? "float-noise" : terminating(exactPerMinute) ? "finer-scale" : "non-terminating";
};

export function unitProblems(ex: LabExperiment): { resource: TerritoryResource; cause: UnitCause; float: number; exactPerMinute: string }[] {
  if ("input" in engineInput(ex)) return [];
  const after = ex.start.construction ? { ...ex.start.buildings, [ex.start.construction.type]: ex.start.construction.level } : ex.start.buildings;
  return [ex.start.buildings, after].flatMap((b) => {
    const float = ratesPerMinute(b, ex.terrain);
    const exact = exactRates(b, ex.terrain);
    return TERRITORY_RESOURCES.filter((r) => exactMicro(float[r], 1440n) === null)
      .map((r) => ({ resource: r, cause: causeOf(exact[r]), float: float[r], exactPerMinute: toText(exact[r]) }));
  });
}

/** One cause per case: the hardest one among its rates. */
export function caseCause(ex: LabExperiment): UnitCause | null {
  const causes = unitProblems(ex).map((p) => p.cause);
  return (["non-terminating", "finer-scale", "float-noise"] as const).find((c) => causes.includes(c)) ?? null;
}
