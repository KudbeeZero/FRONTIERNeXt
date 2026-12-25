import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { QuickTile } from "@shared/quickCommand";
import { QuickCommandView, resolveTileTap } from "./QuickCommand";

const tiles: QuickTile[] = [
  { id: "collect", title: "Collect resources", count: 50, urgency: "ready", summary: "40 iron, 10 fuel waiting", lines: [], target: { kind: "action", action: { kind: "collect", parcelId: "p4", label: "Collect Plot #4" } } },
  { id: "threats", title: "Incoming threats", count: 0, urgency: "idle", summary: "No incoming attacks", lines: [], target: { kind: "none" } },
  { id: "construction", title: "Completed construction", count: 1, urgency: "info", summary: "1 finished", lines: ["Mine level 2 on plot #4"], target: { kind: "expand" } },
  { id: "territory", title: "Manage territory", count: 2, urgency: "idle", summary: "2 territories", lines: [], target: { kind: "action", action: { kind: "open_base", parcelId: "p4", label: "Open your base" } } },
  { id: "battle", title: "Prepare a battle", count: 0, urgency: "ready", summary: "Choose a target with your Commander", lines: [], target: { kind: "open_commander" } },
  { id: "history", title: "Recent history", count: 0, urgency: "idle", summary: "No history yet", lines: [], target: { kind: "none" } },
];

describe("QuickCommandView", () => {
  it("shows all six tiles with their real summaries, and disables the ones with nothing to do", () => {
    const html = renderToStaticMarkup(createElement(QuickCommandView, { title: "Vesper reporting", subtitle: "away 3 hours", tiles, onRun: () => {}, onClose: () => {} }));
    for (const id of ["collect", "threats", "construction", "territory", "battle", "history"]) expect(html).toContain(`data-testid="quick-tile-${id}"`);
    expect(html).toContain("40 iron, 10 fuel waiting");
    expect(html).toContain("No incoming attacks");
    expect(html.match(/<button[^>]*data-testid="quick-tile-(threats|history)"[^>]*disabled=""/g)).toHaveLength(2);
    expect(html).not.toMatch(/data-testid="quick-tile-collect"[^>]*disabled=""/);
  });

  it("runs the tile's existing action on tap, opens the Commander for a battle, and expands a list in place", () => {
    const by = (id: string) => tiles.find((t) => t.id === id)!;
    expect(resolveTileTap(by("collect"), null)).toEqual({ type: "run", run: { kind: "action", action: { kind: "collect", parcelId: "p4", label: "Collect Plot #4" } } });
    expect(resolveTileTap(by("territory"), null)).toMatchObject({ type: "run", run: { action: { kind: "open_base", parcelId: "p4" } } });
    expect(resolveTileTap(by("battle"), null)).toEqual({ type: "run", run: { kind: "open_commander" } });
    expect(resolveTileTap(by("construction"), null)).toEqual({ type: "toggle", next: "construction" });
    expect(resolveTileTap(by("construction"), "construction")).toEqual({ type: "toggle", next: null });
    expect(resolveTileTap(by("construction"), "history")).toEqual({ type: "toggle", next: "construction" });
    expect(resolveTileTap(by("threats"), null)).toEqual({ type: "none" });
  });
});
