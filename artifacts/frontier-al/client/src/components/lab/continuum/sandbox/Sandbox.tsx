/** Holds the sandbox state. The server keeps the territory, so a refresh reads it back. */
import { useEffect, useRef, useState } from "react";
import { createShadowClient, type ShadowResult } from "@/lib/continuumLab/sandbox/client";
import type { ShadowView } from "@shared/continuumShadow";
import { Frame } from "../TerritoryLabView";
import { SandboxView, type SandboxState } from "./SandboxView";

const client = createShadowClient((path, init) => fetch(path, init));

export function Sandbox() {
  const [state, setState] = useState<SandboxState>({ kind: "loading" });
  const busy = useRef(false);

  const apply = async (request: Promise<ShadowResult<ShadowView>>) => {
    const r = await request;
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

  return (
    <Frame view="sandbox">
      <SandboxView
        state={state}
        onAct={(a) => run(() => apply(client.act(a)))}
        onReset={(scenario) => run(() => apply(client.reset(scenario)))}
        onRestartEngine={() => run(() => apply(client.restartEngine()))}
        onReplay={() => run(async () => {
          const r = await client.replay();
          setState((s) => (s.kind !== "ready" ? s : r.kind === "ok" ? { ...s, busy: false, replay: r.value } : { ...s, busy: false, message: r.kind === "off" ? "The shadow mode is off." : r.message }));
        })}
      />
    </Frame>
  );
}
