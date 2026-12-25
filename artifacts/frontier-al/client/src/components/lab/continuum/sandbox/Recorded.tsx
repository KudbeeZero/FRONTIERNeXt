/** Figures copied from one recording, workload-2b3260e RESULT.md. They are not measured by this page or this session. */
const SHARING: [string, string, string, string][] = [
  ["Map read, no actions, median", "37–39 ms", "10–13 ms", "Faster in 3 of 3"],
  ["Map read, no actions, slowest 5%", "369–425 ms", "63–74 ms", "Faster in 3 of 3"],
  ["Map read during hub actions, median", "44–52 ms", "44–59 ms", "No conclusion: slower in 2 rounds, faster in 1"],
  ["Map read during hub actions, median, engine running", "41–48 ms", "50–68 ms", "Slower in 3 of 3; cause not investigated"],
  ["Map read during hub actions, slowest 5%", "242–286 ms", "100–129 ms", "Faster in 3 of 3"],
];
const ENGINE: [string, string, string][] = [
  ["Hub action, median, sharing off", "19 ms", "25–26 ms"],
  ["Hub action, median, sharing on", "20–23 ms", "24–25 ms"],
];

export function Recorded() {
  return (
    <section data-testid="recorded" className="space-y-2 rounded-md border border-sky-500/40 bg-card/60 p-3 text-xs">
      <p className="uppercase tracking-wide text-muted-foreground">Recorded measurements, not from this session</p>
      <p className="text-amber-200">Recorded by the lead on one machine, not independently checked (workload-2b3260e): 2,000 quiet bases and one busy hub, 200 fixed actions, 8 map readers, three rounds.</p>
      <p className="font-bold">Map sharing (a Frontier change, engine not involved)</p>
      {SHARING.map(([what, off, on, result]) => (
        <p key={what} className="border-b border-border/40 pb-1">{what}<br /><span className="font-mono">off {off} · on {on}</span> · {result}</p>
      ))}
      <p className="font-bold">Engine cost (it replaces nothing in Frontier, so it can only add)</p>
      {ENGINE.map(([what, without, withIt]) => (
        <p key={what} className="border-b border-border/40 pb-1">{what}<br /><span className="font-mono">without engine {without} · with engine {withIt}</span></p>
      ))}
      <p className="text-muted-foreground">The recording does not time the quiet territory or the hub on this page separately.</p>
    </section>
  );
}
