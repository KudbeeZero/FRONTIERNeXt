import { useEffect, useState } from "react";
import { createLabLoader, fetchLab } from "@/lib/continuumLab/loader";
import { PerformanceLabView, type BenchGate } from "./PerformanceLabView";

/** Same switch as the correctness view: nothing is shown unless the local server says the lab is on. */
export function PerformanceLab() {
  const [gate, setGate] = useState<BenchGate>({ gate: "loading" });
  useEffect(() => {
    let live = true;
    void createLabLoader(fetchLab).status().then((s) => {
      if (live) setGate(s.kind === "off" ? { gate: "off" } : s.kind === "error" ? { gate: "error", message: s.message } : { gate: "on" });
    });
    return () => { live = false; };
  }, []);
  return <PerformanceLabView gate={gate} />;
}
