/**
 * Continuum shadow mode, local only: a synthetic territory you can play, settled by Frontier's own code on a throwaway
 * PostgreSQL that is deleted when this stops. The game server, its database and port 5000 are never touched.
 *
 *   CONTINUUM_SHADOW=true CONTINUUM_LOCAL_LAB=true APP_ENV=local CONTINUUM_ENGINE_DIR=<engine folder> \
 *     node node_modules/tsx/dist/cli.mjs script/continuum-shadow.ts
 *
 * Then run Vite with CONTINUUM_LAB_API=http://127.0.0.1:5110 and open /lab/continuum?view=sandbox.
 * CONTINUUM_SHADOW_QUIET=<n> adds n quiet synthetic bases; TERRITORY_MAP_SHARED works as in the game.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import express from "express";
import pg from "pg";
import { previewPort, registerContinuumLabRoutes } from "../server/continuumLab/routes";
import { createShadowEngine } from "../server/continuumLab/shadowEngine";
import { createShadowRouter, shadowEnabled } from "../server/continuumLab/shadowRoutes";
import { removeTempDir } from "./local/cleanup";
import { migrate, startPostgres } from "./local/database";

const freePort = () => new Promise<number>((ok) => { const p = net.createServer().listen(0, "127.0.0.1", () => { const { port } = p.address() as net.AddressInfo; p.close(() => ok(port)); }); });

async function main() {
  const port = previewPort(process.env);
  if (!shadowEnabled(process.env, true)) throw new Error("set CONTINUUM_SHADOW=true, CONTINUUM_LOCAL_LAB=true and APP_ENV=local (and not NODE_ENV=production)");
  const quiet = Number(process.env.CONTINUUM_SHADOW_QUIET ?? 0);
  if (!Number.isInteger(quiet) || quiet < 0 || quiet > 20_000) throw new Error("CONTINUUM_SHADOW_QUIET must be 0 to 20000");

  const root = mkdtempSync(path.join(os.tmpdir(), "frontier-shadow-"));
  const postgres = await startPostgres({ dataDir: path.join(root, "pg"), port: await freePort(), password: randomBytes(16).toString("hex"), database: `frontier_shadow_${randomBytes(4).toString("hex")}` });
  const engine = createShadowEngine(process.env.CONTINUUM_ENGINE_DIR, process.env.CONTINUUM_SHADOW_ENTRY);
  let stopping = false;
  const stop = async (code: number) => { if (stopping) return; stopping = true; engine.stop(); await postgres.stop().catch(() => undefined); removeTempDir(root); process.exit(code); };
  process.on("SIGINT", () => void stop(0)).on("SIGTERM", () => void stop(0));
  // Lets a parent process stop this cleanly on Windows, where signals cannot be caught.
  if (process.env.CONTINUUM_SHADOW_STOP_ON_STDIN === "true") process.stdin.on("end", () => void stop(0)).resume();

  try {
    await migrate(postgres.url);
    // Only now is the database module loaded, so it can know no other address than the throwaway one.
    process.env.DATABASE_URL = postgres.url;
    delete process.env.NEON_DATABASE_URL;
    let sql = 0;
    const query = pg.Client.prototype.query;
    pg.Client.prototype.query = function (this: unknown, ...args: unknown[]) { sql++; return (query as Function).apply(this, args); } as never;
    const [{ db }, { DbStorage }, { DbTerritoryStore }, { territoryMapHandler, sharedMapEnabled }, schema, { sql: raw }] = await Promise.all([
      import("../server/db"), import("../server/storage/db"), import("../server/territory/dbStore"), import("../server/territory/mapRead"), import("../server/db-schema"), import("drizzle-orm"),
    ]);
    const { T0, basesFixture } = await import("./mapDensityFixtures.mjs");
    await db!.execute(raw`INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)`);

    // The game reads the time with Date.now(). In this process it starts at a fixed moment and stands still between
    // actions, so the same actions always give the same numbers.
    const startedAt = T0;
    let now = startedAt;
    Date.now = () => now;
    const clock = { now: () => now, set: (ms: number) => { now = ms; } };

    if (quiet) {
      const rows = basesFixture(quiet) as any[];
      for (let i = 0; i < quiet; i += 500) {
        const part = rows.slice(i, i + 500);
        await db!.insert(schema.parcels).values(part.map((b) => ({ id: b.parcelId, plotId: b.plotId, lat: b.lat, lng: b.lng, biome: b.biome, richness: b.richness, ownerId: b.ownerId, ownerType: "player", lastAscendClaimTs: T0 })));
        await db!.insert(schema.territoryBases).values(part.map((b) => ({ parcelId: b.parcelId, ownerId: b.ownerId, buildings: b.buildings, construction: b.construction, stock: b.stock, accruedAt: b.accruedAt, rewardProgress: 0 })));
      }
    }
    const store = new DbTerritoryStore(db!), storage = new DbStorage();
    await storage.initialize();

    const app = express();
    const map = territoryMapHandler(store, { shared: sharedMapEnabled(process.env), fail: (res, e) => { console.error(e); return res.status(500).end(); } });
    app.get("/api/territory-map", (req, res) => void map(req, res));
    app.get("/api/dev/continuum/shadow-usage", (_req, res) => { const c = process.cpuUsage(); res.json({ sqlStatements: sql, cpuMs: (c.user + c.system) / 1000, sharedMap: sharedMapEnabled(process.env), quiet }); });
    app.use("/api/dev/continuum/shadow", createShadowRouter({ db: db!, store, storage, engine, clock, sqlCount: () => sql }, startedAt));
    registerContinuumLabRoutes(app);
    app.use((_req, res) => void res.status(404).json({ error: "Not found" }));
    const server = app.listen(port, "127.0.0.1", () => console.log(`[continuum-shadow] ready on http://127.0.0.1:${port} (${quiet} quiet bases, shared map ${sharedMapEnabled(process.env) ? "on" : "off"})`));
    server.on("error", (e) => { console.error(`[continuum-shadow] ${e.message}`); void stop(1); });
  } catch (error) { console.error(error); await stop(1); }
}

main().catch((error) => { console.error(`[continuum-shadow] refusing to start: ${error.message}`); process.exit(1); });
