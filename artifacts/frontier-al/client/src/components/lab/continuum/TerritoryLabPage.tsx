import { PerformanceLab } from "./bench/PerformanceLab";
import { TerritoryLab } from "./TerritoryLab";

/** The /lab/continuum page. Standalone: no wallet, no game HUD, no chain. ?view=performance shows the dashboard. */
export default function TerritoryLabPage() {
  const view = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("view");
  return view === "performance" ? <PerformanceLab /> : <TerritoryLab />;
}
