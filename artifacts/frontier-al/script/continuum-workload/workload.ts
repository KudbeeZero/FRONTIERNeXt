/** The fixed hub history, the summaries and the report of the shadow-mode workload. No I/O here. */
import type { ShadowAction } from "@shared/continuumShadow";

const wait = (minutes: number): ShadowAction => ({ kind: "wait", ms: minutes * 60_000 });
const collect: ShadowAction = { kind: "collect" };
const PATTERN: ShadowAction[] = [
  wait(5), collect, wait(10), collect, { kind: "build", building: "mine" }, wait(10), collect, { kind: "build", building: "farm" }, wait(1), { kind: "sabotage" },
  wait(60), collect, { kind: "terraform-boost" }, wait(1), { kind: "build", building: "warehouse" }, wait(30), { kind: "orbital-strike" }, { kind: "build", building: "power_plant" }, { kind: "yield-upgrade" }, wait(2),
];
/** 200 actions. The game refuses some of them (highest level, cooldown, construction busy); the same ones every time. */
export const hubPlan = (): ShadowAction[] => Array.from({ length: 10 }, () => PATTERN).flat();

export interface Stats { n: number; median: number; p95: number; max: number }
export function stats(samples: number[]): Stats | null {
  if (!samples.length) return null;
  const s = [...samples].sort((a, b) => a - b), at = (q: number) => s[Math.ceil(q * s.length) - 1];
  return { n: s.length, median: at(0.5), p95: at(0.95), max: s[s.length - 1] };
}

export interface VariantResult {
  shared: boolean;
  engine: boolean;
  /** Why this variant was not recorded. */
  skipped: string | null;
  /** Hub actions with no other traffic. `actions` is the whole request, `game` Frontier's own functions, `sql` per action. */
  alone: { actions: Stats | null; game: Stats | null; sql: Stats | null };
  together: { actions: Stats | null; map: Stats | null };
  idle: { map: Stats | null; sqlPerRead: number; cpuMsPerRead: number };
  accepted: number;
  refused: number;
  simulatedHours: number;
  engineEvents: number | null;
  engineByLength: { from: number; to: number; roundTripMs: number; computeMs: number; samples: number }[];
}

const ms = (s: Stats | null) => (s ? `${s.median.toFixed(1)} / ${s.p95.toFixed(1)} (${s.n})` : "not measured");
const table = (head: string[], rows: string[][]) => [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");

export function markdown(results: VariantResult[]): string {
  const name = (v: VariantResult) => `shared ${v.shared ? "on" : "off"}, engine ${v.engine ? "present" : "absent"}`;
  const done = results.filter((v) => !v.skipped);
  const skipped = results.filter((v) => v.skipped).map((v) => `- ${name(v)}: not recorded: ${v.skipped}`);
  return [
    "# Hub workload", "", "Milliseconds are median / 95th percentile (samples). One machine; nothing here is projected to another.", ...(skipped.length ? ["", ...skipped] : []), "",
    "## Shared map read", "",
    "The map reads and hub actions below, by the shared-map setting. Variants with the engine present are listed too, so its effect on traffic can be seen.", "",
    table(["Variant", "Map, idle", "SQL per map read", "CPU ms per map read", "Map, during actions", "Action, alone", "Action, with map readers", "SQL per action"],
      done.map((v) => [name(v), ms(v.idle.map), v.idle.sqlPerRead.toFixed(1), v.idle.cpuMsPerRead.toFixed(1), ms(v.together.map), ms(v.alone.actions), ms(v.together.actions), v.alone.sql ? String(v.alone.sql.median) : "not measured"])),
    "", "## Engine", "",
    "The engine replaces nothing in Frontier: it only watches. So it can only add cost here, and this table is that cost.",
    "An action's request time also includes building the view of the whole history, with or without the engine.", "",
    table(["Variant", "Frontier's functions", "Whole action request", "Steps done / refused (done includes constructions finishing and sabotage ending)", "Simulated hours", "Engine events per simulated hour"],
      done.map((v) => [name(v), ms(v.alone.game), ms(v.alone.actions), `${v.accepted} / ${v.refused}`, v.simulatedHours.toFixed(1), v.engineEvents === null ? "not measured" : (v.engineEvents / v.simulatedHours).toFixed(2)])),
    ...done.filter((v) => v.engineByLength.length).flatMap((v) => ["", `### Engine time against history length: ${name(v)}`, "",
      table(["Events in history", "Engine compute, median", "Engine round trip, median", "Samples"], v.engineByLength.map((b) => [`${b.from} to ${b.to}`, b.computeMs.toFixed(2), b.roundTripMs.toFixed(2), String(b.samples)]))]),
    "",
  ].join("\n");
}
