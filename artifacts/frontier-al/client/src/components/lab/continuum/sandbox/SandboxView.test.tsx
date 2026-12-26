import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rat, row } from "@shared/continuumShadow";
import { testView } from "@/lib/continuumLab/sandbox/testFixture";
import { Compare } from "./Compare";
import { Tour, TOUR } from "./Tour";
import { SandboxView, type SandboxState } from "./SandboxView";

const html = (state: SandboxState) => renderToStaticMarkup(createElement(SandboxView, { state, onAct: () => {}, onReset: () => {}, onReplay: () => {}, onRestartEngine: () => {} }));
const ready = (view = testView(), over: Partial<Extract<SandboxState, { kind: "ready" }>> = {}): SandboxState => ({ kind: "ready", view, busy: false, message: null, replay: null, ...over });
const green = 'data-verdict="equal"';
const panel = (h: string) => h.slice(h.indexOf('data-testid="verdict"'), h.indexOf('data-testid="verdict"') + 200);

describe("the sandbox page", () => {
  it("off and error say so and show no territory", () => {
    expect(html({ kind: "off" })).toContain("shadow mode is off");
    for (const s of [{ kind: "off" }, { kind: "error", message: "boom" }, { kind: "loading" }] as SandboxState[]) {
      expect(html(s)).not.toContain("territory-scene");
      expect(html(s)).not.toContain(green);
    }
  });
  it("shows the territory, clock, time jumps, the server's actions, history and both sides", () => {
    const h = html(ready());
    for (const id of ["territory-scene", "sandbox-clock", "building-headquarters", "construction", "power", "store-iron", "jump-1h", "jump-24h", "jump-7d", "jump-30d", "act-collect", "act-build-warehouse", "sandbox-reset", "sandbox-replay", "history", "costs"]) expect(h, id).toContain(`data-testid="${id}"`);
    expect(h).toContain("Another building is under construction");
    expect(h).toContain("+1d 1h");
    expect(h).toMatch(/synthetic/i);
  });
  it("is green only when the engine is connected, every check passes and the numbers are equal", () => {
    expect(panel(html(ready()))).toContain(green);
    for (const v of [
      testView({ engine: { connected: false, sha: null, reason: "engine not installed" } }),
      testView({ checks: [{ name: "conservation", ok: false, detail: "iron is off" }] }),
      testView({}, rat(121n)),
      testView({}, rat(120n * 10n ** 12n + 1n, 10n ** 12n)),
    ]) expect(panel(html(ready(v)))).not.toContain(green);
    expect(html(ready(testView({ engine: { connected: false, sha: null, reason: "engine not installed" } })))).toContain("engine not installed");
  });
  it("shows a difference plainly, with both values and the exact fraction", () => {
    const h = html(ready(testView({}, rat(121n, 1n))));
    expect(h).toContain('data-verdict="different"');
    expect(h).toContain("121/1");
    expect(h).toContain("first differs: stored iron");
  });
  it("never calls a tiny difference equal, and says what the threshold is", () => {
    const h = html(ready(testView({}, rat(120n * 10n ** 12n + 1n, 10n ** 12n))));
    expect(h).toContain("Rounding");
    expect(h).toContain("allowed 1/1000000000");
    expect(panel(h)).not.toContain(green);
  });
  it("reports a replay that does not match, and a refusal", () => {
    expect(html(ready(testView(), { replay: { schema: "continuum-shadow/1", steps: 2, identical: false, original: "a", replayed: "b" } }))).toContain("Replay does not match");
    expect(html(ready(testView(), { message: "Not enough iron" }))).toContain("Not enough iron");
  });
  it("a test fixture says so and is never green", () => {
    const h = html(ready(testView({ sessionId: "fixture:preview" })));
    expect(h).toContain("TEST FIXTURE");
    expect(h).not.toContain(green);
  });
  it("names no first difference when nothing was compared", () => {
    expect(html(ready(testView({ sessionId: "fixture:preview" })))).not.toContain("first differs");
  });
  it("shows each interval's rates, limit, earnings, losses and residuals", () => {
    const h = html(ready());
    for (const text of ["Rate 9.8/min", "limit 700", "made 150", "lost 30", "gained 120", "lasted 1h"]) expect(h).toContain(text);
    expect(h).toContain("changed past time");
  });
  it("offers a 20 minute wait, before the longer ones", () => {
    const h = html(ready());
    expect(h.indexOf('data-testid="jump-20m"')).toBeGreaterThan(-1);
    expect(h.indexOf('data-testid="jump-20m"')).toBeLessThan(h.indexOf('data-testid="jump-1h"'));
  });
  it("explains in plain words when Frontier changed past time, and only then", () => {
    const h = html(ready());
    expect(h).toContain('data-testid="past-time"');
    expect(h).toContain("Known game defect");
    const quiet = testView();
    expect(html(ready({ ...quiet, steps: quiet.steps.filter((s) => s.interval?.fromMs !== s.interval?.toMs) }))).not.toContain('data-testid="past-time"');
    expect(html(ready(testView({ sessionId: "fixture:preview" })))).not.toContain('data-testid="past-time"');
  });
  it("offers both scenarios and says which is loaded", () => {
    const h = html(ready(testView({ scenario: "hub" })));
    expect(h).toContain('data-testid="scenario-quiet"');
    expect(h).toMatch(/data-testid="scenario-hub"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-testid="scenario-hub"/);
  });
  it("disables actions while one is in flight, and stacks in one column on a phone", () => {
    expect(html(ready(testView(), { busy: true }))).toMatch(/data-testid="jump-1h"[^>]*disabled|disabled=""[^>]*data-testid="jump-1h"/);
    expect(html(ready())).toMatch(/grid-cols-1[^"]*lg:grid-cols-2/);
  });
});

const section = (h: string, id: string) => { const from = h.indexOf(`data-testid="${id}"`); return from < 0 ? "" : h.slice(from, h.indexOf("</section>", from)); };

describe("the timeline", () => {
  it("says when production happened, at which rate, and what was lost", () => {
    const t = section(html(ready()), "timeline");
    for (const text of ["+0s → +1h", "9.8/min", "made 150", "30 lost", "store limit 700"]) expect(t, text).toContain(text);
  });
  it("marks an instant event and the iron it moved on past time", () => {
    const t = section(html(ready()), "timeline");
    expect(t).toContain("Yield upgrade");
    expect(t).toContain("no time passed");
    expect(t).toContain("Frontier +1, engine 0");
  });
  it("leaves out refused actions and claims nothing without an engine ledger", () => {
    const v = testView();
    v.steps = [{ ...v.steps[0], interval: { ...v.steps[0].interval!, engine: null } }, { ...v.steps[1], label: "Refused thing", refused: "no", interval: null }];
    const t = section(html(ready(v)), "timeline");
    expect(t).toContain("no engine ledger");
    expect(t).not.toContain("Refused thing");
    expect(t).not.toContain("made 150");
  });
});

describe("why the two sides disagree", () => {
  it("names the amount, the event and the cause when an instant step moved Frontier's number", () => {
    const a = section(html(ready(testView({}, rat(119n)))), "agreement");
    for (const text of ["iron", "Frontier holds 120", "engine 119", "1 more", "Yield upgrade", "time already played"]) expect(a, text).toContain(text);
  });
  it("names no cause when no instant step shows one", () => {
    const v = testView({}, rat(119n));
    v.steps = [v.steps[0]];
    const a = section(html(ready(v)), "agreement");
    expect(a).toContain("cause is not identified");
    expect(a).not.toContain("time already played");
  });
  it("does not claim agreement without an engine", () => {
    const a = section(html(ready(testView({ engine: { connected: false, sha: null, reason: "gone" } }))), "agreement");
    expect(a).toContain("No comparison");
    expect(a).not.toMatch(/same amounts/);
  });
});

describe("after a collection", () => {
  const collected = (withCollect: boolean) => {
    const v = testView();
    v.collected = v.collected.map((r) => (r.name === "iron" ? row("iron", rat(25n), rat(0n), rat(0n)) : r));
    v.verdict = "different";
    if (withCollect) v.steps = [...v.steps, { ...v.steps[1], seq: 3, action: { kind: "collect" }, label: "Collect", interval: { ...v.steps[1].interval!, gained: [] } }];
    return section(html(ready(v)), "agreement");
  };
  it("points to the earlier step whose extra amount was then collected, without claiming it explains everything", () => {
    for (const text of ["iron, collected", "collected after", "Yield upgrade", "cannot say whether anything else"]) expect(collected(true), text).toContain(text);
  });
  it("names nothing when no collection followed", () => expect(collected(false)).toContain("cause is not identified"));
  it("shows the explanation before the territory, where a phone reaches it first", () => {
    const h = html(ready());
    expect(h.indexOf('data-testid="agreement"')).toBeLessThan(h.indexOf('data-testid="territory-scene"'));
  });
});

describe("limits", () => {
  it("says power is short, a store is full and when construction ends", () => {
    const v = testView();
    v.territory = { ...v.territory, capacity: 120 };
    const h = html(ready(v));
    expect(h).toContain("Build or upgrade a Power Plant");
    expect(section(h, "territory-scene")).toContain("FULL");
    expect(h).toContain("ready in 20s");
  });
});

describe("the guided tour and the comparison", () => {
  const tour = (index: number, busy = false) => renderToStaticMarkup(createElement(Tour, { index, busy, onIndex: () => {}, onDo: () => {} }));
  it("covers reset, 20 minutes, yield upgrade, collect, replay, restart and the hub", () => {
    expect(TOUR.map((t) => t.run.kind)).toEqual(expect.arrayContaining(["reset", "act", "replay", "restart"]));
    expect(TOUR).toContainEqual(expect.objectContaining({ run: { kind: "act", action: { kind: "wait", ms: 1_200_000 } } }));
    expect(TOUR).toContainEqual(expect.objectContaining({ run: { kind: "reset", scenario: "hub" } }));
    // The first walk: wait 20 minutes, upgrade, read both sides side by side, replay.
    expect(TOUR.slice(0, 5).map((t) => (t.run.kind === "act" ? t.run.action.kind : t.run.kind))).toEqual(["reset", "wait", "yield-upgrade", "look", "replay"]);
    expect(tour(0)).toContain(`Step 1 of ${TOUR.length}`);
    expect(tour(1, true)).toMatch(/disabled=""[^>]*data-testid="tour-do"|data-testid="tour-do"[^>]*disabled/);
  });
  it("offers a 20 minute jump", () => expect(html(ready())).toContain('data-testid="jump-20m"'));
  it("shows a territory not played yet as not recorded, and lists what was not measured", () => {
    const h = renderToStaticMarkup(createElement(Compare, { seen: { quiet: testView() } }));
    expect(h).toContain("Not played since this page was loaded");
    expect(h).toContain("Not measured");
    expect(h.indexOf("Correctness")).toBeLessThan(h.indexOf("Speed"));
  });
  it("quotes the one recording with its limits, apart from the live figures", () => {
    const h = renderToStaticMarkup(createElement(Compare, { seen: {} }));
    const rec = section(h, "recorded");
    for (const text of ["workload-2b3260e", "Recorded by the lead", "one machine", "not independently checked", "No conclusion", "37–39 ms", "10–13 ms", "41–48 ms", "50–68 ms", "Map sharing", "Engine cost"]) expect(rec, text).toContain(text);
    expect(rec).not.toContain("timing-f0b25fd");
  });
  it("counts one step and one event in the singular", () => {
    const h = renderToStaticMarkup(createElement(Compare, { seen: { quiet: testView() } }));
    expect(h).toContain("1 step ended different");
    expect(h).not.toContain("1 steps");
  });
  it("never counts a fixture as a recording", () => {
    const h = renderToStaticMarkup(createElement(Compare, { seen: { quiet: testView({ sessionId: "fixture:preview" }) } }));
    expect(h).not.toContain('data-verdict="equal"');
  });
});
