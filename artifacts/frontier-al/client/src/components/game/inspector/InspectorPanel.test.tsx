import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TerritoryView } from "@shared/territory";
import { InspectorPanel, inspected, type InspectorPanelProps } from "./InspectorPanel";

const stock = (iron: number) => ({ iron, fuel: 0, crystal: 0, food: 0, research: 0 });
const territory = {
  parcelId: "p1", plotId: 7, capacity: 300, rates: stock(6.4), power: { supply: 10, demand: 8, efficiency: 1 },
  base: { buildings: { headquarters: 1 }, construction: { type: "mine", level: 1, startedAt: 0, completesAt: 90_000 }, stock: stock(300), accruedAt: 60_000 },
} as unknown as TerritoryView;
const props: InspectorPanelProps = {
  territory, serverNow: 60_000, receivedAgoMs: 1_000, onClose: () => {},
  entries: [{ seq: 1, atMs: 1_000, kind: "first-seen", parcelId: "p1", label: "Started watching this territory" }, { seq: 2, atMs: 2_000, kind: "collect", parcelId: "p1", label: "Collected 42 iron" }],
  segments: [{ parcelId: "p1", fromMs: 0, toMs: 60_000, ratePerMinute: stock(6.4), capacity: 300, from: stock(0), to: stock(6.4) }],
};
const html = (over: Partial<InspectorPanelProps> = {}) => renderToStaticMarkup(createElement(InspectorPanel, { ...props, ...over }));

describe("the Continuum Inspector panel", () => {
  it("shows Frontier's own state and what this browser saw", () => {
    const h = html();
    for (const text of ["Plot #7", "300 of 300", "6.4/min", "Mine level 1", "30s left", "Collected 42 iron", "live local game"]) expect(h, text).toContain(text);
  });
  it("names the plot next to the title, before any result", () => {
    const h = html();
    expect(h.indexOf("Plot #7")).toBeGreaterThan(-1);
    expect(h.indexOf("Plot #7")).toBeLessThan(h.indexOf("Observer not connected"));
  });
  it("says so when the selected plot is not one it can show", () => {
    expect(html()).not.toContain("not one of your territories");
    expect(html({ selectedElsewhere: true })).toContain("The selected plot is not one of your territories. This is your Plot #7.");
  });
  it("shows the selected territory, and another one only when the selection is not the player's", () => {
    const a = { ...territory, parcelId: "a" }, b = { ...territory, parcelId: "b" };
    expect(inspected([a, b], "b")).toEqual({ territory: b, selectedElsewhere: false });
    expect(inspected([a, b], null)).toEqual({ territory: a, selectedElsewhere: false });
    expect(inspected([a, b], "for-sale")).toEqual({ territory: a, selectedElsewhere: true });
    expect(inspected([], "for-sale")).toEqual({ territory: null, selectedElsewhere: false });
  });
  it("never shows a comparison, a verdict or a Continuum number without an observer", () => {
    const h = html();
    expect(h).toContain("Observer not connected");
    expect(h).toContain("not observed");
    expect(h).not.toMatch(/data-verdict|matches|agree|identical/i);
  });
  it("says a full store is losing production without giving an amount", () => {
    expect(html()).toContain("loss amount not measured");
  });
  it("warns when the data is old, and copes with no territory", () => {
    expect(html({ receivedAgoMs: 40_000 })).toContain("Stale");
    expect(html()).not.toContain("Stale");
    expect(html({ territory: null, serverNow: null, receivedAgoMs: null, entries: [], segments: [] })).toContain("No territory to show");
  });
  it("is a bottom sheet on a phone and a side panel on a desk", () => {
    expect(html()).toMatch(/inset-x-0[^"]*md:w-96/);
  });
});
