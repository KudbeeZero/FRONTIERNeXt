import { describe, expect, it, vi } from "vitest";
import type { Express, Request, Response } from "express";
import type { CommanderDnaProfileV1 } from "@shared/commanderGenesis";
import type { IStorage } from "../storage/interface";
import { registerCommanderGenesisRoutes } from "./genesisRoutes";

const commanderId = "8b06066e-29a4-4d31-b8bd-27c4f4cb9661";
const profile: CommanderDnaProfileV1 = {
  generatorVersion: 1,
  archetype: "architect",
  dna: [60, 45, 35, 55, 50, 65, 65, 45, 45, 35] as const,
  dnaHash: "0".repeat(64),
  createdAt: 1_735_000_000_000,
};

type Handler = (req: Request, res: Response) => Promise<unknown>;

function reply() {
  const result: { statusCode: number; body?: unknown; headers: Record<string, string> } = { statusCode: 200, headers: {} };
  const response = {
    setHeader(name: string, value: string) { result.headers[name.toLowerCase()] = value; return response; },
    status(statusCode: number) { result.statusCode = statusCode; return response; },
    json(body: unknown) { result.body = body; return response; },
  } as unknown as Response;
  return { result, response };
}

function request(playerId?: string, body?: unknown): Request {
  return {
    params: { commanderId },
    body,
    headers: playerId ? { "x-test-player": playerId } : {},
  } as unknown as Request;
}

describe("owner-only Commander Genesis API", () => {
  const getProfile = vi.fn(async () => null as CommanderDnaProfileV1 | null);
  const beginProfile = vi.fn(async () => ({ profile, created: true }));
  const storage = { getCommanderGenesis: getProfile, beginCommanderGenesis: beginProfile } as unknown as IStorage;
  const handlers = new Map<string, Handler>();
  const app = {
    get(path: string, handler: Handler) { handlers.set(`GET ${path}`, handler); return app; },
    post(path: string, handler: Handler) { handlers.set(`POST ${path}`, handler); return app; },
  } as unknown as Express;
  registerCommanderGenesisRoutes(app, {
    storage,
    playerIdForRequest: (req) => {
      const value = req.headers["x-test-player"];
      return typeof value === "string" ? value : null;
    },
  });
  const read = handlers.get("GET /api/commanders/:commanderId/genesis")!;
  const begin = handlers.get("POST /api/commanders/:commanderId/genesis")!;

  it("requires an authenticated owner and returns an explicit unseeded state", async () => {
    const anonymous = reply();
    await read(request(), anonymous.response);
    expect(anonymous.result.statusCode).toBe(401);

    const owner = reply();
    await read(request("owner"), owner.response);
    expect(owner.result.statusCode).toBe(200);
    expect(owner.result.body).toEqual({ status: "unseeded", profile: null });
    expect(owner.result.headers["cache-control"]).toBe("no-store");
  });

  it("rejects client-provided seeds and unknown body properties", async () => {
    const response = reply();
    await begin(request("owner", { archetype: "architect", seed: "client-input-must-be-rejected" }), response.response);
    expect(response.result.statusCode).toBe(400);
    expect(beginProfile).not.toHaveBeenCalled();
  });

  it("returns only the owner's versioned DNA profile and never a seed", async () => {
    const response = reply();
    await begin(request("owner", { archetype: "architect" }), response.response);
    expect(response.result.statusCode).toBe(201);
    expect(response.result.body).toEqual({ status: "seeded", created: true, profile });
    expect(JSON.stringify(response.result.body)).not.toMatch(/"seed"|privateSeed/i);
    expect(beginProfile).toHaveBeenCalledWith("owner", commanderId, "architect");
  });

  it("does not expose DNA to a rival", async () => {
    getProfile.mockRejectedValueOnce(new Error("Commander not found"));
    const response = reply();
    await read(request("rival"), response.response);
    expect(response.result.statusCode).toBe(404);
    expect(response.result.body).toEqual({ error: "Commander not found" });
  });
});
