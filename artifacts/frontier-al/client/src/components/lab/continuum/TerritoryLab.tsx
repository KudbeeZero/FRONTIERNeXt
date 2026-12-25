import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createLabLoader, fetchLab } from "@/lib/continuumLab/loader";
import { loadLabPage, loadRunState, type LabLoader, type LabPageState } from "@/lib/continuumLab/pageLoad";
import { runIdFor, type Selection } from "@/lib/continuumLab/catalog";
import { TerritoryLabView } from "./TerritoryLabView";

function runParam(): string | null {
  return typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("run");
}

/** Fetches through the lab loader and renders the view. Reads only; every request is a GET to a lab path. */
export function TerritoryLab({ loader }: { loader?: LabLoader }) {
  const lab = useMemo(() => loader ?? createLabLoader(fetchLab), [loader]);
  const [state, setState] = useState<LabPageState>({ gate: "loading" });
  const latest = useRef(0);

  useEffect(() => {
    let live = true;
    void loadLabPage(lab, runParam()).then((s) => { if (live) setState(s); });
    return () => { live = false; };
  }, [lab]);

  const onSelect = useCallback((selection: Selection) => {
    if (state.gate !== "on") return;
    const { catalog } = state;
    const ticket = ++latest.current;
    setState({ ...state, selection, unknownRunParam: false, run: { kind: "loading" } });
    const runId = runIdFor(catalog, selection.fixtureId, selection.horizon);
    if (runId && typeof window !== "undefined") window.history.replaceState(null, "", `?run=${encodeURIComponent(runId)}`);
    void loadRunState(lab, catalog, selection).then((run) => {
      if (ticket === latest.current) setState((s) => (s.gate === "on" ? { ...s, run } : s));
    });
  }, [lab, state]);

  return <TerritoryLabView state={state} onSelect={onSelect} />;
}
