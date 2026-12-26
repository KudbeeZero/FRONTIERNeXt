import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { quantity, rat } from "@shared/continuumShadow";
import { observeRow } from "@shared/continuumObserve";
import { observeView } from "@/lib/inspector/observeFixture";
import { ObserverSection, type ObserverState } from "./ObserverSection";

const html = (state: ObserverState) => renderToStaticMarkup(createElement(ObserverSection, { state }));
const ok = (view = observeView(), over: Partial<Extract<ObserverState, { kind: "ok" }>> = {}): ObserverState => ({ kind: "ok", view, events: view.events, ageMs: 1_000, requestMs: 4.2, requests: 3, problem: null, ...over });
const BOUND = rat(1n, 10n ** 9n);

describe("the observer section", () => {
  it("names the evidence, both results, the exact difference and the engine", () => {
    const h = html(ok());
    for (const text of ["live local game", "Frontier 120", "Continuum 120", "difference 0", 'data-verdict="equal"', "Collect", "last settled"]) expect(h, text).toContain(text);
  });
  it("never shows green for a fixture, a lost engine or stale data", () => {
    for (const s of [
      ok(observeView({ source: "synthetic-fixture" })),
      ok(observeView({ engine: { connected: false, sha: null, reason: "engine gone" } })),
      ok(observeView(), { ageMs: 30_000 }),
      ok(observeView(), { problem: "the observer answered 500" }),
    ]) expect(html(s)).not.toContain('data-verdict="equal"');
    expect(html(ok(observeView({ source: "synthetic-fixture" })))).toContain("SYNTHETIC FIXTURE");
    expect(html(ok(observeView(), { ageMs: 30_000 }))).toContain("Stale");
  });
  it("shows timing as its own verdict, never as equal", () => {
    const row = observeRow("iron", rat(121n), rat(120n), BOUND, rat(2n));
    const h = html(ok(observeView({ total: [row], verdict: "timing" })));
    expect(h).toContain('data-verdict="timing"');
    expect(h).toContain("instant of a change is not known");
  });
  it("makes a change applied to past time obvious, and marks the first difference", () => {
    const e = { ...observeView().events[0], seq: 2, label: "Yield upgrade", verdict: "different" as const, firstDifference: true, jump: { iron: quantity(rat(128n, 5n)), fuel: quantity(rat(0n)), crystal: quantity(rat(0n)), food: quantity(rat(0n)), research: quantity(rat(0n)) } };
    const h = html(ok(observeView({ events: [e] })));
    expect(h).toContain("Changed past time");
    expect(h).toContain("iron +25.6");
    expect(h).toContain("first difference");
  });
  it("shows each interval with its rate, limit and what the engine says was made and lost", () => {
    const h = html(ok());
    for (const text of ["59s", "6.4/min", "limit 300", "iron made 150", "lost 30", "the game records no losses", "made 120"]) expect(h, text).toContain(text);
    const without = observeView({ ledger: null });
    without.events = [{ ...without.events[0], interval: { ...without.events[0].interval!, engine: null } }];
    expect(html(ok(without))).toContain("no engine ledger");
    expect(html(ok(without))).not.toContain("made 150");
  });
  const zero = quantity(rat(0n));
  const jump = { iron: quantity(rat(27n, 2n)), fuel: zero, crystal: zero, food: zero, research: zero };
  const off = observeRow("iron", rat(130n), rat(120n), BOUND, rat(0n));
  const changed = { ...observeView().events[0], seq: 2, kind: "terms-changed" as const, label: "Plot changed: yield 1 to 1.2", verdict: "different" as const, firstDifference: true, jump };
  const later = { ...observeView().events[0], seq: 3, kind: "clock-moved" as const, label: "Developer tool: 120 min passed", verdict: "different" as const };
  const why = (h: string) => h.slice(h.indexOf('data-testid="why"'), h.indexOf("</div>", h.indexOf('data-testid="why"')));
  it("says why at the top: the first differing event and what it moved on past time", () => {
    const h = html(ok(observeView({ total: [off], verdict: "different", events: [changed, later] })));
    for (const text of ["First difference", "Plot changed: yield 1 to 1.2", "iron +13.5", "already played"]) expect(why(h), text).toContain(text);
    expect(h.indexOf('data-testid="why"')).toBeLessThan(h.indexOf("Frontier 130"));
  });
  it("names no cause it was not shown, and says nothing when the two agree", () => {
    const h = html(ok(observeView({ total: [off], verdict: "different", events: [later] })));
    expect(why(h)).toContain("cause is not identified");
    expect(why(h)).not.toContain("already played");
    expect(html(ok())).not.toContain('data-testid="why"');
  });
  it("does not time a developer clock jump with the wall clock", () => {
    const h = html(ok(observeView({ events: [{ ...later, atMs: "1000", verdict: "equal" }] })));
    expect(h).toContain("game time was skipped");
    expect(h).not.toContain("0s at");
    expect(h).not.toContain("not measured · observer");
  });
  it("has plain words for every other state, with no result in any", () => {
    for (const [s, text] of [[{ kind: "loading" }, "Asking the observer"], [{ kind: "unwatched" }, "not watching this territory"], [{ kind: "unavailable", message: "down" }, "Observer unavailable: down"]] as const) {
      expect(html(s)).toContain(text);
      expect(html(s)).not.toContain("data-verdict");
    }
  });
});
