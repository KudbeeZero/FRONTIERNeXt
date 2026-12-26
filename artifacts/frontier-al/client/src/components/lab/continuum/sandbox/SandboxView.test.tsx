import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rat } from "@shared/continuumShadow";
import { testView } from "@/lib/continuumLab/sandbox/testFixture";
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
