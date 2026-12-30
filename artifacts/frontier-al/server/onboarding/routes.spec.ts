import express from "express";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyGuideChange, readGuide } from "@shared/onboarding";
import { registerOnboardingRoutes } from "./routes";

const lists = new Map<string, string[]>([["alice", ["economy-101"]], ["bravo", []]]);
let base = "";
let close = () => {};

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  registerOnboardingRoutes(app, {
    storage: {
      getPassedCourses: async (id) => { const l = lists.get(id); if (!l) throw new Error("Player not found"); return l; },
      updateGuide: async (id, change) => { lists.set(id, applyGuideChange(lists.get(id) ?? [], change)); return readGuide(lists.get(id)!); },
    },
    playerIdForRequest: (req) => (req.headers["x-test-player"] as string) ?? null,
  });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/onboarding`;
  close = () => server.close();
});
afterAll(() => close());

const call = async (player: string | null, body?: unknown) => {
  const r = await fetch(base, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(player ? { "x-test-player": player } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};

describe("guide progress API", () => {
  it("needs a signed-in player", async () => {
    expect((await call(null)).status).toBe(401);
    expect((await call(null, { mark: "base" })).status).toBe(401);
  });

  it("keeps each player's progress apart, and their lessons untouched", async () => {
    expect((await call("alice")).body).toEqual({ status: "none", marks: [] });
    expect((await call("alice", { mark: "explore" })).body).toEqual({ status: "active", marks: ["explore"] });
    expect((await call("alice", { status: "paused" })).body).toEqual({ status: "paused", marks: ["explore"] });
    expect((await call("bravo")).body).toEqual({ status: "none", marks: [] });
    expect(lists.get("alice")).toContain("economy-101");
  });

  it("refuses steps that only the game itself can complete, other people's ids and unknown fields", async () => {
    for (const body of [{ mark: "claim" }, { mark: "mine" }, { mark: "x" }, { status: "none" }, { mark: "base", playerId: "bravo" }, {}, { restart: false }]) {
      expect((await call("alice", body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("answers for an unknown player without leaking details", async () => {
    expect(await call("ghost")).toEqual({ status: 404, body: { error: "Player not found" } });
  });
});
