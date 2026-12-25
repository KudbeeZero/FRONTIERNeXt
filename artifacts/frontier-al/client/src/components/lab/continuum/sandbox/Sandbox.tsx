/** Holds the sandbox state. The server keeps the territory, so a refresh reads it back. */
import { useEffect, useRef, useState } from "react";
import { createShadowClient, type ShadowResult } from "@/lib/continuumLab/sandbox/client";
import type { ShadowScenario, ShadowView } from "@shared/continuumShadow";
import { Frame } from "../TerritoryLabView";
import { Compare } from "./Compare";
import { SandboxView, type SandboxState } from "./SandboxView";
import { Tour, type TourRun } from "./Tour";

const client = createShadowClient((path, init) => fetch(path, init));

export function Sandbox() {
  const [state, setState] = useState<SandboxState>({ kind: "loading" });
  const busy = useRef(false);
  const [tour, setTour] = useState(0);
  // The last view received for each territory, for the comparison. Gone on refresh.
  const [seen, setSeen] = useState<Partial<Record<ShadowScenario, ShadowView>>>({});

  const apply = async (request: Promise<ShadowResult<ShadowView>>) => {
    const r = await request;
    if (r.kind === "ok") setSeen((s) => ({ ...s, [r.value.scenario]: r.value }));
    setState((s) => {
      if (r.kind === "ok") return { kind: "ready", view: r.value, busy: false, message: null, replay: null };
      if (r.kind === "off") return { kind: "off" };
      // A refusal or a failure keeps what is on screen and says what happened.
      return s.kind === "ready" ? { ...s, busy: false, message: r.message } : { kind: "error", message: r.message };
    });
  };
  const run = (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setState((s) => (s.kind === "ready" ? { ...s, busy: true, message: null } : s));
    void work().finally(() => { busy.current = false; });
  };
  useEffect(() => { void apply(client.view()); }, []);

  const replay = () => run(async () => {
    const r = await client.replay();
    setState((s) => (s.kind !== "ready" ? s : r.kind === "ok" ? { ...s, busy: false, replay: r.value } : { ...s, busy: false, message: r.kind === "off" ? "The shadow mode is off." : r.message }));
  });
  const reset = (scenario: ShadowScenario) => run(() => apply(client.reset(scenario)));
  const restart = () => run(() => apply(client.restartEngine()));
  const guided = (t: TourRun) => (t.kind === "reset" ? reset(t.scenario) : t.kind === "act" ? run(() => apply(client.act(t.action))) : t.kind === "replay" ? replay() : t.kind === "look" ? document.querySelector('[data-testid="agreement"]')?.scrollIntoView({ behavior: "smooth" }) : restart());

  return (
    <Frame view="sandbox">
      {state.kind === "ready" && <div className="mb-3"><Tour index={tour} busy={state.busy} onIndex={setTour} onDo={guided} /></div>}
      <SandboxView
        state={state}
        onAct={(a) => run(() => apply(client.act(a)))}
        onReset={reset}
        onRestartEngine={restart}
        onReplay={replay}
      />
      {state.kind === "ready" && <div className="mt-3"><Compare seen={seen} /></div>}
    </Frame>
  );
}
