import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { quantity, rat } from "@shared/continuumShadow";
import { observeRow, type ObserveView } from "@shared/continuumObserve";
import { observeEvent, observeView, TERMS } from "@/lib/inspector/observeFixture";
import { ObserverSection, type ObserverState } from "./ObserverSection";

const html = (state: ObserverState) => renderToStaticMarkup(createElement(ObserverSection, { state }));
const ok = (view: ObserveView = observeView(), over: Partial<Extract<ObserverState, { kind: "ok" }>> = {}): ObserverState => ({ kind: "ok", view, events: view.events, ageMs: 1_000, requestMs: 4.2, requests: 3, problem: null, ...over });
const BOUND = rat(1n, 10n ** 9n);
const zero = quantity(rat(0n));
const res = (iron = zero) => ({ iron, fuel: zero, crystal: zero, food: zero, research: zero });
const off = observeRow("iron", rat(130n), rat(120n), BOUND, rat(0n));
const green = /data-verdict="(equal|rounding)"/;
const why = (h: string) => h.slice(h.indexOf('data-testid="why"'), h.indexOf("</div>", h.indexOf('data-testid="why"')));
const changed = observeEvent({ seq: 2, kind: "terms-changed", label: "Plot changed: yield 1 to 1.2", verdict: "different", firstDifference: true, gained: [off], jump: res(quantity(rat(27n, 2n))), terms: { before: TERMS, after: { ...TERMS, yield: 1.2, ratesPerMinute: { ...TERMS.ratesPerMinute, iron: 7.7 } } } });
const later = observeEvent({ seq: 3, kind: "clock-moved", label: "Developer tool: 120 min passed", verdict: "different", gained: [off] });
const differing = (events = [changed, later]) => observeView({ total: [off], verdict: "different", events });

describe("the observer section", () => {
  it("names the evidence, both results, the raw difference and both bounds", () => {
    const h = html(ok());
    for (const text of ["live local game", "Frontier 120", "Continuum 120", "difference 0", "rounding allows 1.00e-9", "timing allows 0", 'data-verdict="equal"', "Collect", "stored clock"]) expect(h, text).toContain(text);
  });
  it("shows each event's commit time to the microsecond, its source, version, id and terms", () => {
    const h = html(ok(differing()));
    for (const text of [".123456", "database commit time", "version 3", "id 748", "yield 1 → 1.2", "6.4 → 7.7", "terms unchanged"]) expect(h, text).toContain(text);
  });
  it("never shows green for a fixture, a lost engine, a server-stale or old answer, or a failed request", () => {
    for (const s of [
      ok(observeView({ source: "synthetic-fixture" })),
      ok(observeView({ engine: { connected: false, sha: null, reason: "engine gone" } })),
      ok(observeView({ stale: true, missingReason: "the engine did not answer in time" })),
      ok(observeView(), { ageMs: 30_000 }),
      ok(observeView(), { problem: "the observer answered 500" }),
    ]) expect(html(s)).not.toMatch(green);
    expect(html(ok(observeView({ stale: true, missingReason: "the engine did not answer in time" })))).toContain("the engine did not answer in time");
  });
  it("ends a server reason with one full stop", () => {
    const reason = "The engine stopped.";
    const h = html(ok(observeView({ stale: true, missingReason: reason, engine: { connected: false, sha: null, reason } })));
    expect(h).toContain("Stale: The engine stopped. Showing");
    expect(h).not.toContain("..");
  });
  it("keeps the event's own verdict and says when the step since the event before cannot be compared", () => {
    const unknown = observeRow("iron", rat(125n), null, BOUND, rat(0n));
    const h = html(ok(observeView({ events: [observeEvent({ verdict: "rounding", gained: [unknown] })] })));
    const event = h.slice(h.indexOf("Observed events"), h.indexOf('data-testid="health"'));
    expect(event).toContain('data-verdict="rounding"');
    expect(event).toContain("this step cannot be compared: the event before had no answer");
    expect(event).not.toContain("engine none");
  });
  it("does not add that sentence to an event that itself had no answer", () => {
    const unknown = observeRow("iron", rat(125n), null, BOUND, rat(0n));
    const h = html(ok(observeView({ events: [observeEvent({ verdict: "missing", missingReason: "The engine stopped.", gained: [unknown] })] })));
    expect(h).toContain("No answer: The engine stopped.");
    expect(h).not.toContain("the event before had no answer");
  });
  it("never shows a pending comparison as agreement", () => {
    const h = html(ok(observeView({ events: [observeEvent({ verdict: "pending", gained: [] })] })));
    expect(h).toContain('data-verdict="pending"');
    expect(h).not.toMatch(green);
    expect(h).toContain("not compared yet");
  });
  it("gives a missing answer its reason", () => {
    const h = html(ok(observeView({ events: [observeEvent({ verdict: "missing", gained: [], missingReason: "queue full" })] })));
    expect(h).toContain("queue full");
  });
  it("keeps timing apart, with its reason and size", () => {
    const row = observeRow("iron", rat(121n), rat(120n), BOUND, rat(2n));
    const u = [{ eventId: "748", reason: "overlapping-actions" as const, ms: 40, bound: res(quantity(rat(2n))) }];
    const h = html(ok(observeView({ total: [row], verdict: "timing", uncertainty: u, events: [observeEvent({ verdict: "timing", gained: [row], uncertainty: u })] })));
    expect(h).toContain('data-verdict="timing"');
    for (const text of ["timing allows 2", "before a change that had already been committed", "40 ms", "iron 2"]) expect(h, text).toContain(text);
  });
  it("says why at the top, and names no cause it was not shown", () => {
    const h = html(ok(differing()));
    for (const text of ["First difference", "Plot changed: yield 1 to 1.2", "iron +13.5", "already played"]) expect(why(h), text).toContain(text);
    expect(h.indexOf('data-testid="why"')).toBeLessThan(h.indexOf("Frontier 130"));
    expect(why(html(ok(differing([later]))))).toContain("cause is not identified");
    expect(html(ok())).not.toContain('data-testid="why"');
  });
  it("makes an unexplained change prominent even when the totals agree", () => {
    const h = html(ok(observeView({ events: [observeEvent({ kind: "unexplained", label: "Stored iron changed with no action" })] })));
    expect(h).toContain('data-testid="unexplained"');
    expect(h.indexOf('data-testid="unexplained"')).toBeLessThan(h.indexOf("Frontier 120"));
  });
  it("does not time a developer clock jump with the wall clock", () => {
    const h = html(ok(observeView({ events: [{ ...later, atMs: "1000" }] })));
    expect(h).toContain("game time was skipped");
    expect(h).not.toContain("0s at");
  });
  it("shows each interval's rates, limit, and what the engine says was made and lost", () => {
    const h = html(ok());
    for (const text of ["59s", "6.4/min", "limit 300", "iron made 150", "lost 30", "the game records no losses", "made 120"]) expect(h, text).toContain(text);
  });
  it("keeps the observer's health in a closed part", () => {
    const h = html(ok());
    const health = h.slice(h.indexOf('<details data-testid="health"'));
    expect(health).not.toMatch(/^<details[^>]* open/);
    for (const text of ["connected", "reconnects 2", "ready", "1 / 4 / 100", "3 ms", "9 ms", "timeouts 1", "malformed 0", "lost changes 0", "dropped comparisons 0"]) expect(health, text).toContain(text);
  });
  it("has plain words for every other state, with no result in any", () => {
    for (const [s, text] of [[{ kind: "loading" }, "Asking the observer"], [{ kind: "unwatched" }, "not watching this territory"], [{ kind: "signed-out" }, "Sign in"], [{ kind: "forbidden" }, "not yours"], [{ kind: "unavailable", message: "down" }, "Observer unavailable: down"]] as const) {
      expect(html(s)).toContain(text);
      expect(html(s)).not.toContain("data-verdict");
    }
  });
});
