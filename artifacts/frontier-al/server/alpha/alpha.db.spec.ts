/** Invitations, accounts and the door of the private alpha, over real HTTP and real Postgres in a database this file creates and drops. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import http from "node:http";
import express from "express";
import { Client, Pool } from "pg";

const BASE = process.env.DATABASE_URL, ADMIN = "k".repeat(40);
describe.skipIf(!BASE)("private alpha (Postgres)", () => {
  const name = `alpha_${randomUUID().slice(0, 8)}`, url = (d: string) => { const u = new URL(BASE!); u.pathname = `/${d}`; return u.toString(); }, saved = { ALPHA_MODE: process.env.ALPHA_MODE, ADMIN_KEY: process.env.ADMIN_KEY, AUTH_RATE_LIMIT: process.env.AUTH_RATE_LIMIT };
  let pool: Pool, server: http.Server, origin = "", alpha: any, clock = 0; const ended: string[] = [];
  const ask = async (path: string, o: { token?: string; admin?: string; body?: object; cookie?: string } = {}) => {
    const r = await fetch(origin + path, { method: o.body ? "POST" : "GET", headers: { "content-type": "application/json", ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.admin ? { "x-admin-key": o.admin } : {}), ...(o.cookie ? { cookie: o.cookie } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as any, cookie: r.headers.get("set-cookie") ?? "" };
  };
  const admin = (path: string, body: object = {}) => ask(`/api/alpha/admin/${path}`, { admin: ADMIN, body });
  const invited = async (who = "Ann") => { const { body } = await admin("invites", { label: who }); return { invite: body, me: (await ask("/api/alpha/join", { body: { code: body.code, name: who } })).body }; };
  const count = async (t: string) => +(await pool.query(`SELECT count(*) n FROM ${t}`)).rows[0].n;

  beforeAll(async () => {
    const c = new Client({ connectionString: BASE }); await c.connect(); await c.query(`CREATE DATABASE ${c.escapeIdentifier(name)}`); await c.end();
    const { migrate } = await import("../../script/local/database"); await migrate(url(name)); expect(await migrate(url(name))).toEqual([]);
    Object.assign(process.env, { DATABASE_URL: url(name), ALPHA_MODE: "true", ADMIN_KEY: ADMIN, AUTH_RATE_LIMIT: "1000" });
    pool = new Pool({ connectionString: url(name) }); await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    const { DbStorage } = await import("../storage/db"), { db } = await import("../db"), { AlphaService } = await import("./service"), { registerAlpha } = await import("./routes");
    const storage = new DbStorage(); await storage.initialize();
    alpha = new AlphaService(db, storage as any, () => Date.now() + clock);
    const app = express(); app.use(express.json()); registerAlpha(app, alpha, (p) => ended.push(p)); app.use((_q, r) => void r.json({ inside: true }));
    server = http.createServer(app); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); origin = `http://127.0.0.1:${(server.address() as any).port}`;
  }, 90_000);
  afterAll(async () => {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    process.env.DATABASE_URL = BASE; server?.close(); await pool?.end();
    const c = new Client({ connectionString: BASE }); await c.connect(); await c.query(`DROP DATABASE ${c.escapeIdentifier(name)} WITH (FORCE)`); await c.end();
  });

  it("lets a stranger see the door and nothing else", async () => {
    expect((await ask("/api/alpha/status")).body).toEqual({ alpha: true, signedIn: false, address: null });
    for (const p of ["/api/game/state", "/api/auth/me", "/API/GAME/STATE", "/api/trade/orders"]) expect((await ask(p)).status, p).toBe(401);
    for (const p of ["/api/dev/quick-auth", "/api/auth/nonce", "/api/markets", "/nft/metadata/1"]) expect((await ask(p, { body: {} })).status, p).toBe(404);
    for (const a of [undefined, "wrong"]) expect((await ask("/api/alpha/admin/invites", { admin: a, body: {} })).status).toBe(403);
    expect((await ask("/api/game/state", { token: "x.y" })).status).toBe(401);
  });
  it("makes one account from one invitation, with its own player and name, and lets it in", async () => {
    const { invite, me } = await invited("Ann");
    expect(me.key).toMatch(/^([A-Z2-9]{5}-){3}[A-Z2-9]{5}$/);
    expect((await ask("/api/game/state", { token: me.token })).body).toEqual({ inside: true });
    expect((await pool.query("SELECT name FROM players WHERE address = $1", [me.address])).rows).toEqual([{ name: "Ann" }]);
    expect((await ask("/api/alpha/join", { body: { code: invite.code, name: "Eve" } })).status).toBe(403);
    // Neither the code nor the key can be read back, from the database or from the owner's list.
    const kept = JSON.stringify([(await pool.query("SELECT * FROM alpha_invites")).rows, (await pool.query("SELECT * FROM alpha_accounts")).rows, (await ask("/api/alpha/admin/overview", { admin: ADMIN })).body]);
    for (const secret of [invite.code, me.key, invite.code.replace(/-/g, "")]) expect(kept).not.toContain(secret);
  });
  it("gives one account when the same invitation is sent ten times at once", async () => {
    const { body } = await admin("invites", { label: "Race" }), before = [await count("alpha_accounts"), await count("players")];
    const all = await Promise.all(Array.from({ length: 10 }, (_, i) => ask("/api/alpha/join", { body: { code: body.code, name: `Racer ${i}` } })));
    expect(all.filter((r) => r.status === 200)).toHaveLength(1);
    expect([await count("alpha_accounts"), await count("players")]).toEqual(before.map((n) => n + 1));
  });
  it("brings a tester back to the same player with their key, typed carelessly", async () => {
    const { me } = await invited("Bo"), back = await ask("/api/alpha/enter", { body: { key: ` ${me.key.toLowerCase().replace(/-/g, " ")} ` } });
    expect(back.body.address).toBe(me.address);
    expect(back.body.key).toBeUndefined();
    expect((await ask("/api/game/state", { cookie: back.cookie.split(";")[0] })).status).toBe(200);
    expect(back.cookie).toMatch(/HttpOnly/i);
    for (const key of ["", null, {}, "AAAAA-AAAAA-AAAAA-AAAAA"]) expect((await ask("/api/alpha/enter", { body: { key } })).status).toBe(403);
  });
  it("refuses expired and revoked invitations and unusable names, without using the invitation up", async () => {
    const a = (await admin("invites", { days: 1 })).body, b = (await admin("invites")).body, c = (await admin("invites")).body;
    clock = 2 * 86_400_000; expect((await ask("/api/alpha/join", { body: { code: a.code, name: "Late" } })).status).toBe(403); clock = 0;
    expect((await admin(`invites/${b.id}/revoke`)).status).toBe(200);
    expect((await ask("/api/alpha/join", { body: { code: b.code, name: "Gone" } })).status).toBe(403);
    for (const bad of ["", "x", "<b>hi</b>", "a".repeat(25), 7]) expect((await ask("/api/alpha/join", { body: { code: c.code, name: bad } })).status).toBe(400);
    expect((await ask("/api/alpha/join", { body: { code: c.code, name: "Zoë O'Neil" } })).status).toBe(200);
    expect((await admin(`invites/${c.id}/revoke`)).status).toBe(409);
  });
  it("ends a switched-off tester's sessions at once, and nobody else's", async () => {
    const x = (await invited("Cy")).me, y = (await invited("Di")).me;
    const id = (await pool.query("SELECT id, player_id FROM alpha_accounts WHERE address = $1", [x.address])).rows[0];
    expect((await ask("/api/game/state", { token: x.token })).status).toBe(200);
    await admin(`accounts/${id.id}/disable`);
    expect(ended).toContain(id.player_id);
    expect((await ask("/api/game/state", { token: x.token })).status).toBe(401);
    expect((await ask("/api/alpha/enter", { body: { key: x.key } })).status).toBe(403);
    expect((await ask("/api/game/state", { token: y.token })).status).toBe(200);
    await admin(`accounts/${id.id}/enable`); await new Promise((r) => setTimeout(r, 5));
    expect((await ask("/api/game/state", { token: x.token })).status).toBe(401); // an old session stays ended
    expect((await ask("/api/game/state", { token: (await ask("/api/alpha/enter", { body: { key: x.key } })).body.token })).status).toBe(200);
  });
  it("replaces a lost key: the old key and old sessions stop, the player stays", async () => {
    const { me } = await invited("Flo"), id = (await pool.query("SELECT id FROM alpha_accounts WHERE address = $1", [me.address])).rows[0].id;
    const { key } = (await admin(`accounts/${id}/reset-key`)).body; await new Promise((r) => setTimeout(r, 5));
    expect((await ask("/api/alpha/enter", { body: { key: me.key } })).status).toBe(403);
    expect((await ask("/api/game/state", { token: me.token })).status).toBe(401);
    expect((await ask("/api/alpha/enter", { body: { key } })).body.address).toBe(me.address);
  });
});
