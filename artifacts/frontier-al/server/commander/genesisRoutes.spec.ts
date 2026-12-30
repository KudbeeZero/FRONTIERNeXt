import { describe, expect, it, vi } from "vitest";
import type { Express, Request, Response } from "express";
import type { CommanderDnaProfileV1 } from "@shared/commanderGenesis";
import type { IStorage } from "../storage/interface";
import { createCommanderGenesisRouteHandlers, registerCommanderGenesisRoutes } from "./genesisRoutes";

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
  const personal = { id: "5d0c4f0e-2f44-4a39-9a0e-3f6f9a1d1a11", name: "Ada Voss", createdAt: 1_735_000_000_000, renamedAt: null, archetype: null };
  const getPersonal = vi.fn(async () => null as typeof personal | null);
  const createPersonal = vi.fn(async (_id: string, name: string) => ({ commander: { ...personal, name }, created: true }));
  const renamePersonal = vi.fn(async (_id: string, name: string) => ({ ...personal, name, renamedAt: 1_735_000_100_000 }));
  const storage = {
    getCommanderGenesis: getProfile, beginCommanderGenesis: beginProfile,
    getPersonalCommander: getPersonal, createPersonalCommander: createPersonal, renamePersonalCommander: renamePersonal,
  } as unknown as IStorage;
  const handlers = new Map<string, Handler>();
  const app = {
    get(path: string, handler: Handler) { handlers.set(`GET ${path}`, handler); return app; },
    post(path: string, ...fns: Handler[]) { handlers.set(`POST ${path}`, fns[fns.length - 1]); return app; },
    patch(path: string, ...fns: Handler[]) { handlers.set(`PATCH ${path}`, fns[fns.length - 1]); return app; },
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

  const personalRead = handlers.get("GET /api/personal-commander")!;
  const personalCreate = handlers.get("POST /api/personal-commander")!;
  const personalRename = handlers.get("PATCH /api/personal-commander")!;

  it("the free personal Commander endpoints need a session and never read an owner from the request", async () => {
    for (const handler of [personalRead, personalCreate, personalRename]) {
      const r = reply();
      await handler({ params: {}, body: { name: "Ada Voss", playerId: "someone-else" }, headers: {} } as unknown as Request, r.response);
      expect(r.result.statusCode).toBe(401);
    }
    expect(createPersonal).not.toHaveBeenCalled();
    expect(renamePersonal).not.toHaveBeenCalled();
  });

  it("reports an un-named account honestly, then names it once (201) and answers repeats with 200", async () => {
    const none = reply();
    await personalRead(request("p1"), none.response);
    expect(none.result.body).toEqual({ status: "none", commander: null });
    expect(none.result.headers["cache-control"]).toBe("no-store");

    const made = reply();
    await personalCreate(request("p1", { name: "  Ada   Voss " }), made.response);
    expect(made.result.statusCode).toBe(201);
    expect(createPersonal).toHaveBeenCalledWith("p1", "Ada Voss"); // the player id came from the session, the name was normalized

    createPersonal.mockResolvedValueOnce({ commander: personal, created: false });
    const again = reply();
    await personalCreate(request("p1", { name: "Other" }), again.response);
    expect(again.result.statusCode).toBe(200);
  });

  it("refuses unusable names and unknown body fields before touching storage", async () => {
    createPersonal.mockClear();
    for (const body of [{}, { name: "" }, { name: "A" }, { name: "x".repeat(25) }, { name: "<b>hi</b>" }, { name: 42 }, { name: "Ada Voss", playerId: "x" }, null]) {
      const r = reply();
      await personalCreate(request("p1", body), r.response);
      expect(r.result.statusCode, JSON.stringify(body)).toBe(400);
    }
    expect(createPersonal).not.toHaveBeenCalled();
  });

  it("renames, or says to name the Commander first", async () => {
    const ok = reply();
    await personalRename(request("p1", { name: "Ada V." }), ok.response);
    expect(ok.result.statusCode).toBe(200);
    expect(renamePersonal).toHaveBeenCalledWith("p1", "Ada V.");
    renamePersonal.mockRejectedValueOnce(new Error("Personal Commander not found"));
    const missing = reply();
    await personalRename(request("p2", { name: "Nobody" }), missing.response);
    expect(missing.result.statusCode).toBe(404);
  });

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

describe("a session whose player no longer exists", () => {
  it("is told the session ended, not that naming failed", async () => {
    const handlers = createCommanderGenesisRouteHandlers({ storage: { createPersonalCommander: async () => { throw new Error("Player not found"); } } as unknown as IStorage, playerIdForRequest: () => "gone" });
    const r = reply();
    await handlers.personalCreate({ params: {}, body: { name: "Ada Voss" }, headers: {} } as unknown as Request, r.response);
    expect(r.result.statusCode).toBe(401);
  });
});
