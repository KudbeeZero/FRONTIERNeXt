import { PerformanceLab } from "./bench/PerformanceLab";
import { Sandbox } from "./sandbox/Sandbox";
import { TerritoryLab } from "./TerritoryLab";

/** The /lab/continuum page. Standalone: no wallet, no game HUD, no chain. ?view=performance shows the dashboard, ?view=sandbox the sandbox. */
export default function TerritoryLabPage() {
  const view = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("view");
  if (view === "sandbox") return <Sandbox />;
  return view === "performance" ? <PerformanceLab /> : <TerritoryLab />;
}
