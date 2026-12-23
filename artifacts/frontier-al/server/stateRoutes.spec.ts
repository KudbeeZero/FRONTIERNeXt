import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { markStaleOnWrite } from "./stateRoutes";
import type { StateFeed } from "./stateFeed";

/** Run the middleware for one request and return how often it marked the feed stale (start + finish). */
function run(method: string, path: string): number {
  const markStale = vi.fn();
  const finish: Array<() => void> = [];
  const res = { once: (_event: string, fn: () => void) => { finish.push(fn); } } as unknown as Response;
  const next = vi.fn();
  markStaleOnWrite({ markStale } as unknown as StateFeed)({ method, path } as Request, res, next);
  finish.forEach((fn) => fn());
  expect(next).toHaveBeenCalledOnce();
  return markStale.mock.calls.length;
}

describe("markStaleOnWrite", () => {
  it("marks the world stale at the start and the end of a write that can change it", () => {
    expect(run("POST", "/actions/build")).toBe(2);
    expect(run("POST", "/actions/attack")).toBe(2);
  });

  it("never marks the world stale for a read", () => {
    expect(run("GET", "/game/state")).toBe(0);
  });

  it("does not mark the world stale for Commander chat, which only stores messages", () => {
    // Otherwise every question forces a full 21,000-plot reload of the shared world state.
    expect(run("POST", "/actions/commander/ask")).toBe(0);
    expect(run("POST", "/actions/commander/prefs")).toBe(0);
  });

  it("still marks the world stale for other Commander-adjacent writes", () => {
    expect(run("POST", "/actions/commander/ask-extra")).toBe(2);
    expect(run("POST", "/actions/switch-commander")).toBe(2);
  });
});
