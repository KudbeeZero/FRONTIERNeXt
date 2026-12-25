import { SYNTHETIC_BENCH } from "@/lib/continuumLab/bench/fixtures";
import { LAB_OFF_TEXT } from "@/lib/continuumLab/strings";
import { Frame } from "../TerritoryLabView";
import { PerformanceDashboard } from "./PerformanceDashboard";

export type BenchGate = { gate: "loading" } | { gate: "off" } | { gate: "error"; message: string } | { gate: "on" };

export function PerformanceLabView({ gate }: { gate: BenchGate }) {
  return (
    <Frame view="performance">
      {gate.gate === "loading" && <p role="status">Loading the lab…</p>}
      {gate.gate === "off" && <p data-testid="lab-off">{LAB_OFF_TEXT}</p>}
      {gate.gate === "error" && <p role="alert" data-testid="lab-error" className="break-words text-red-300">{gate.message}</p>}
      {gate.gate === "on" && <PerformanceDashboard input={SYNTHETIC_BENCH} />}
    </Frame>
  );
}
