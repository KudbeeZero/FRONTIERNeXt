import { describe, expect, it } from "vitest";
import { clampView, hitTest, panBy, project, zoomBy, type MapView, keyAction, homeRadius, plotPx, reachFor, zoomAt, cellOutline, needsRecentre, cardLeft, chipSpot, boxAt, hoverSpot } from "./projection";

const view: MapView = { lat: 0, lng: 0, radius: 1000 };
const size = { w: 800, h: 600 };

describe("the tactical map projection", () => {
  it("puts the view centre in the middle, north up and east right", () => {
    expect(project(0, 0, view, size)).toEqual({ x: 400, y: 300 });
    expect(project(5, 0, view, size)!.y).toBeLessThan(300);
    expect(project(0, 5, view, size)!.x).toBeGreaterThan(400);
  });
  it("hides the far side of the planet", () => {
    expect(project(0, 180, view, size)).toBeNull();
    expect(project(0, 95, view, size)).toBeNull();
  });
  it("keeps the dragged ground under the pointer", () => {
    const moved = panBy(view, 40, 30);
    const p = project(0, 0, moved, size)!;
    expect(p.x).toBeCloseTo(440, 0);
    expect(p.y).toBeCloseTo(330, 0);
  });
  it("keeps zoom and latitude inside their limits and wraps longitude", () => {
    expect(zoomBy(view, 1e9).radius).toBe(clampView({ ...view, radius: 1e12 }).radius);
    expect(clampView({ lat: 120, lng: 190, radius: 1 })).toMatchObject({ lat: 85, lng: -170 });
    expect(clampView({ lat: 0, lng: 0, radius: 1 }).radius).toBeGreaterThan(100);
  });
  it("picks the nearest visible plot within reach, or none", () => {
    const plots = [{ id: "a", lat: 0, lng: 0 }, { id: "b", lat: 0, lng: 1 }, { id: "far", lat: 0, lng: 180 }];
    expect(hitTest(plots, view, size, 401, 300, 10)?.id).toBe("a");
    expect(hitTest(plots, view, size, 416, 300, 10)?.id).toBe("b");
    expect(hitTest(plots, view, size, 100, 100, 10)).toBeNull();
  });
});

describe("the map by keyboard", () => {
  it("pans with the arrows, zooms with plus and minus, picks with Enter, goes back with Home", () => {
    expect(keyAction("ArrowLeft")).toEqual({ pan: [80, 0] });
    expect(keyAction("ArrowDown")).toEqual({ pan: [0, -80] });
    expect(keyAction("+")).toEqual({ zoom: 1.35 });
    expect(keyAction("-")).toEqual({ zoom: 1 / 1.35 });
    expect(keyAction("Enter")).toEqual({ pick: true });
    expect(keyAction("Home")).toEqual({ home: true });
    expect(keyAction("Escape")).toBeNull();
    expect(keyAction("a")).toBeNull();
  });
});

describe("the map on a big screen", () => {
  it("starts closer in, so plots are not specks, and never further out than before", () => {
    expect(plotPx(homeRadius({ w: 800, h: 794 }))).toBeCloseTo(41, 0);
    expect(plotPx(homeRadius({ w: 1630, h: 1333 }))).toBeGreaterThan(65);
  });
  it("accepts a click anywhere on a plot, not only near its centre", () => {
    expect(reachFor(500)).toBe(14);
    expect(reachFor(2_800)).toBeGreaterThan(30);
    expect(reachFor(6_000)).toBeCloseTo(plotPx(6_000) * 0.62);
  });
  it("zooms about the pointer: the ground under it stays put", () => {
    const view = { lat: 10, lng: 20, radius: 2_000 }, size = { w: 1_600, h: 1_200 };
    const before = project(10.6, 21.1, view, size)!;
    const after = project(10.6, 21.1, zoomAt(view, 1.5, before.x, before.y, size), size)!;
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(2);
  });
  it("does not drift when already as close as it goes", () => {
    const view = { lat: 10, lng: 20, radius: 6_000 };
    expect(zoomAt(view, 1.5, 0, 0, { w: 800, h: 600 })).toEqual(view);
  });
});

describe("the chosen plot", () => {
  it("is outlined as its own tile: the ground nearer to it than to any neighbour", () => {
    const outline = cellOutline({ x: 100, y: 100 }, [{ x: 140, y: 100 }, { x: 60, y: 100 }, { x: 100, y: 140 }, { x: 100, y: 60 }], 200);
    expect(outline).toHaveLength(4);
    for (const p of outline) expect([Math.abs(p.x - 100), Math.abs(p.y - 100)]).toEqual([20, 20]);
  });
  it("moves the view only when the plot is off screen or near the edge", () => {
    const size = { w: 1_000, h: 800 };
    expect(needsRecentre({ x: 500, y: 400 }, size)).toBe(false);
    expect(needsRecentre({ x: 200, y: 200 }, size)).toBe(false);
    expect(needsRecentre({ x: 40, y: 400 }, size)).toBe(true);
    expect(needsRecentre(null, size)).toBe(true);
  });
});

describe("where the card goes", () => {
  const size = { w: 1_000, h: 800 };
  it("opens away from the launch plot, so it does not hide it", () => {
    expect(cardLeft(500, 40, 256, size, 600)).toBe(500 - 40 - 256);
    expect(cardLeft(500, 40, 256, size, 400)).toBe(540);
    expect(cardLeft(500, 40, 256, size, null)).toBe(540);
  });
  it("stays on the map when the preferred side has no room", () => {
    expect(cardLeft(100, 40, 256, size, 200)).toBe(140);
    expect(cardLeft(900, 40, 256, size, 100)).toBe(900 - 40 - 256);
  });
});

describe("the LAUNCH and TARGET labels", () => {
  const overlaps = (a: ReturnType<typeof boxAt>, b: ReturnType<typeof boxAt>) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;
  it("sit where asked when nothing is there", () => {
    expect(chipSpot({ x: 100, y: 100 }, 24, 56, -1, [])).toEqual({ x: 100, y: 64 });
    expect(chipSpot({ x: 100, y: 100 }, 24, 56, 1, [])).toEqual({ x: 100, y: 138 });
  });
  it("move off a neighbouring plot's number", () => {
    const number = boxAt({ x: 110, y: 66 }, 40, 13);
    const spot = chipSpot({ x: 100, y: 100 }, 24, 56, -1, [number]);
    expect(overlaps(boxAt(spot, 56, 18), number)).toBe(false);
  });
});

describe("the label under the pointer", () => {
  const size = { w: 1_000, h: 800 };
  const card = { left: 500, top: 36, w: 352, h: 700 };
  it("sits below and right of the pointer", () => {
    expect(hoverSpot({ x: 100, y: 100 }, size, null)).toEqual({ left: 114, top: 114 });
  });
  it("turns to the other side rather than lie on the card", () => {
    expect(hoverSpot({ x: 480, y: 300 }, size, card)).toEqual({ left: 206, top: 314 });
  });
  it("turns at the map's edge too", () => {
    expect(hoverSpot({ x: 950, y: 100 }, size, null)!.left).toBe(950 - 14 - 260);
  });
  it("is not shown when neither side is clear", () => {
    expect(hoverSpot({ x: 120, y: 300 }, size, { left: 0, top: 36, w: 600, h: 700 })).toBeNull();
  });
});
