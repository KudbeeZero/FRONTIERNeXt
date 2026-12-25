/**
 * The page's data flow as plain async functions, so every state can be tested without a browser.
 * The component only calls these and renders the result.
 */
import type { LabRunCatalog, LabStatus } from "@shared/continuumLab";
import { fixturesOf, runIdFor, selectionForRunId, type Selection } from "./catalog";
import type { createLabLoader } from "./loader";
import { buildRunView, type RunView } from "./viewModel";

export type LabLoader = ReturnType<typeof createLabLoader>;

export type RunPanelState =
  | { kind: "none" }
  | { kind: "no-run" }
  | { kind: "loading" }
  | { kind: "unknown" }
  | { kind: "error"; message: string }
  | { kind: "ready"; view: RunView };

export type LabPageState =
  | { gate: "loading" }
  | { gate: "off" }
  | { gate: "error"; message: string }
  | { gate: "on"; status: LabStatus; catalog: LabRunCatalog; selection: Selection | null; unknownRunParam: boolean; run: RunPanelState };

export async function loadRunState(loader: LabLoader, catalog: LabRunCatalog, selection: Selection): Promise<RunPanelState> {
  const runId = runIdFor(catalog, selection.fixtureId, selection.horizon);
  if (!runId) return { kind: "no-run" };
  const result = await loader.run(runId);
  if (result.kind === "ok") return { kind: "ready", view: buildRunView(result.raw) };
  if (result.kind === "unknown") return { kind: "unknown" };
  if (result.kind === "off") return { kind: "error", message: "The lab was switched off." };
  return { kind: "error", message: result.message };
}

export async function loadLabPage(loader: LabLoader, runParam: string | null): Promise<LabPageState> {
  const status = await loader.status();
  if (status.kind === "off") return { gate: "off" };
  if (status.kind === "error") return { gate: "error", message: status.message };
  const cat = await loader.catalog();
  if (cat.kind === "off") return { gate: "off" };
  if (cat.kind === "error") return { gate: "error", message: cat.message };
  const selection = selectionForRunId(cat.catalog, runParam);
  const unknownRunParam = runParam !== null && selection === null;
  const run: RunPanelState = selection ? await loadRunState(loader, cat.catalog, selection) : { kind: "none" };
  return { gate: "on", status: status.status, catalog: cat.catalog, selection, unknownRunParam, run };
}

/** The horizon to keep when the fixture changes: the current one if recorded, else the first recorded. */
export function horizonFor(catalog: LabRunCatalog, fixtureId: string, preferred: Selection["horizon"] | null): Selection["horizon"] | null {
  const fx = fixturesOf(catalog).find((f) => f.id === fixtureId);
  if (!fx || fx.horizons.length === 0) return null;
  return preferred && fx.horizons.includes(preferred) ? preferred : fx.horizons[0];
}
