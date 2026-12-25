import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SYNTHETIC_BENCH } from "@/lib/continuumLab/bench/fixtures";
import { PerformanceDashboard } from "./PerformanceDashboard";
import { PerformanceLabView } from "./PerformanceLabView";

const html = renderToStaticMarkup(createElement(PerformanceDashboard, { input: SYNTHETIC_BENCH }));

describe("the performance dashboard", () => {
  it("says the numbers are invented before the verdict or any number", () => {
    const at = html.indexOf("INVENTED NUMBERS, NOT A MEASUREMENT");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(html.indexOf('data-testid="bench-verdict"'));
  });
  it("puts the verdict, then growth, then the table with correctness first", () => {
    expect(html.indexOf('data-testid="bench-verdict"')).toBeLessThan(html.indexOf('data-testid="bench-panel"'));
    expect(html.indexOf('data-testid="bench-panel"')).toBeLessThan(html.indexOf('data-testid="bench-table"'));
    const table = html.slice(html.indexOf('data-testid="bench-table"'));
    expect(table.indexOf(">Correctness<")).toBeLessThan(table.indexOf(">Latency"));
    expect(html).toContain("Speed says nothing about correctness.");
  });
  it("never paints invented numbers green and shows the example's miss", () => {
    expect(html).not.toMatch(/data-tone="held"/);
    expect(html).toContain("HYPOTHESIS MISSED");
  });
  it("names both series in text and offers every metric", () => {
    for (const t of ["Baseline (as on main)", "Shared read", "Latency per request", "Throughput", "Server CPU per request", "Database reads per request", "Server memory", "Response size"]) expect(html).toContain(t);
  });
  it("says what the numbers cannot show", () => expect(html).toContain("Players will not feel this today"));
  it("a file that cannot be trusted renders a refusal and no numbers", () => {
    const bad = { ...structuredClone(SYNTHETIC_BENCH), schema: "other" };
    const h = renderToStaticMarkup(createElement(PerformanceDashboard, { input: bad }));
    expect(h).toContain('data-testid="bench-invalid"');
    expect(h).not.toContain('data-testid="bench-panel"');
  });
});

describe("the gate", () => {
  it("shows nothing when the lab is off", () => {
    const h = renderToStaticMarkup(createElement(PerformanceLabView, { gate: { gate: "off" } }));
    expect(h).toContain('data-testid="lab-off"');
    expect(h).not.toContain('data-testid="bench-panel"');
  });
  it("shows the dashboard under the simulation banner when the lab is on", () => {
    const h = renderToStaticMarkup(createElement(PerformanceLabView, { gate: { gate: "on" } }));
    expect(h).toContain("SIMULATION — NO REAL RESOURCES");
    expect(h).toContain('data-testid="bench-panel"');
  });
});

describe("on a narrow screen", () => {
  it("the correctness column comes before the series name, so it is visible without scrolling", () => {
    const table = html.slice(html.indexOf('data-testid="bench-table"'));
    expect(table.indexOf(">Correctness<")).toBeLessThan(table.indexOf(">Series<"));
  });
});
