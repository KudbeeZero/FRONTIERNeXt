/** The door of the private alpha: registered before every other route, and only when ALPHA_MODE is on. */
import type { Express, Request, Response } from "express";
import { getAuth, sessionIssuedAt, setSessionCookie, signSession } from "../auth";
import { authLimiter, requireAdminKey } from "../security";
import { AlphaError, type AlphaService } from "./service";
import { accessFor } from "./mode";

export function registerAlpha(app: Express, alpha: AlphaService, endSockets: (playerId: string) => void): void {
  const run = (work: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    try { res.json(await work(req, res)); } catch (e) {
      if (e instanceof AlphaError) return void res.status(e.status).json({ error: e.message });
      console.error("[alpha]", e instanceof Error ? e.message : "failed");
      res.status(500).json({ error: "Something went wrong. Try again." });
    }
  };
  const welcome = async (req: Request) => { const auth = getAuth(req); return auth && (await alpha.active(auth.playerId, sessionIssuedAt(req))) ? auth : null; };

  app.use(async (req, res, next) => {
    try {
      const need = accessFor(req.path);
      if (need === "open") return next();
      if (need === "closed") return void res.status(404).json({ error: "Not available in the private alpha" });
      if (need === "admin") return requireAdminKey(req, res) ? next() : undefined;
      if (await welcome(req)) return next();
      res.status(401).json({ error: "Sign in to the private alpha", code: "ALPHA_SIGN_IN" });
    } catch { res.status(503).json({ error: "The game is not reachable just now. Try again." }); }
  });

  const signIn = (res: Response, who: { address: string; playerId: string; name: string; key?: string }) => {
    const token = signSession({ address: who.address, playerId: who.playerId });
    setSessionCookie(res, token);
    return { token, address: who.address, name: who.name, ...(who.key ? { key: who.key } : {}) };
  };
  app.get("/api/alpha/status", run(async (req) => { const auth = await welcome(req); return { alpha: true, signedIn: !!auth, address: auth?.address ?? null }; }));
  app.post("/api/alpha/join", authLimiter, run(async (req, res) => signIn(res, await alpha.join(req.body?.code, req.body?.name))));
  app.post("/api/alpha/enter", authLimiter, run(async (req, res) => signIn(res, await alpha.enter(req.body?.key))));

  // The owner's side. The door above has already asked for the administration key.
  app.get("/api/alpha/admin/overview", run(() => alpha.overview()));
  app.post("/api/alpha/admin/invites", run((req) => alpha.invite(req.body?.label, req.body?.days)));
  app.post("/api/alpha/admin/invites/:id/revoke", run(async (req) => { await alpha.revoke(String(req.params.id)); return { ok: true }; }));
  app.post("/api/alpha/admin/accounts/:id/disable", run(async (req) => { const p = await alpha.setDisabled(String(req.params.id), true); if (p) endSockets(p); return { ok: true }; }));
  app.post("/api/alpha/admin/accounts/:id/enable", run(async (req) => { await alpha.setDisabled(String(req.params.id), false); return { ok: true }; }));
  app.post("/api/alpha/admin/accounts/:id/reset-key", run(async (req) => { const { key, playerId } = await alpha.resetKey(String(req.params.id)); if (playerId) endSockets(playerId); return { key }; }));
}
