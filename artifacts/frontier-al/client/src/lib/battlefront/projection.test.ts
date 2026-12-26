import { describe, expect, it } from "vitest";
import { clampView, hitTest, panBy, project, zoomBy, type MapView, keyAction } from "./projection";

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
