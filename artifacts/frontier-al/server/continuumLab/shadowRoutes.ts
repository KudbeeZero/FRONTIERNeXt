/**
 * Shadow mode over HTTP, for this machine only. Mounted by script/continuum-shadow.ts and by nothing else: the game server
 * never imports this file. Requests are handled one at a time, because they share one clock.
 */
import express, { type Request, type Response, type Router } from "express";
import { continuumLabEnabled } from "@shared/continuumLab";
import { SHADOW_SCENARIOS, isShadowAction, type ShadowScenario } from "@shared/continuumShadow";
import { isLocalRequest } from "../config/environment";
import { ShadowRefusal, ShadowSession, type ShadowDeps } from "./shadowSession";

export const SHADOW_FLAG = "CONTINUUM_SHADOW";
type Env = Record<string, string | undefined>;
export const shadowEnabled = (env: Env, local: boolean) => env[SHADOW_FLAG] === "true" && continuumLabEnabled(env, local);

export function createShadowRouter(deps: ShadowDeps, startedAt: number, env: () => Env = () => process.env): Router {
  const router = express.Router();
  let session: Promise<ShadowSession> | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const current = () => (session ??= ShadowSession.start(deps, "quiet", startedAt));

  const one = (run: (req: Request) => Promise<unknown>) => (req: Request, res: Response) => {
    queue = queue.then(async () => {
      try { res.json(await run(req)); } catch (error) {
        if (error instanceof ShadowRefusal) return void res.status(409).json({ error: error.message });
        console.error("[continuum-shadow]", error);
        res.status(500).json({ error: "The shadow session failed; see the local console" });
      }
    });
  };

  router.use((req, res, next) => {
    const local = isLocalRequest({ remoteAddress: req.socket.remoteAddress, host: req.headers.host, origin: req.headers.origin });
    if (!shadowEnabled(env(), local)) return void res.status(404).json({ error: "Not found" });
    res.setHeader("Cache-Control", "no-store");
    // A form or an image on another page cannot send JSON, so it cannot press these buttons.
    if (req.method === "POST" && !req.is("application/json")) return void res.status(415).json({ error: "Send JSON" });
    next();
  });
  router.use(express.json({ limit: "2kb" }));

  router.get("/", one(async () => (await current()).view()));
  router.post("/act", one(async (req) => {
    const action = req.body?.action;
    if (!isShadowAction(action)) throw new ShadowRefusal("Unknown action");
    const s = await current();
    await s.act(action);
    return s.view();
  }));
  router.post("/reset", one(async (req) => {
    const scenario = (req.body?.scenario ?? "quiet") as ShadowScenario;
    if (!SHADOW_SCENARIOS.includes(scenario)) throw new ShadowRefusal("Unknown scenario");
    session = ShadowSession.start(deps, scenario, startedAt);
    return (await session).view();
  }));
  router.post("/replay", one(async () => (await current()).replay()));
  router.post("/restart-engine", one(async () => {
    const s = await current();
    await deps.engine.restart();
    await s.askAgain();
    return s.view();
  }));
  router.use((error: Error, _req: Request, res: Response, _next: unknown) => void res.status(400).json({ error: "Not valid JSON" }));
  router.use((_req, res) => void res.status(404).json({ error: "Not found" }));
  return router;
}
