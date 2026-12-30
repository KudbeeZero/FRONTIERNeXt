/**
 * HTTP surface for Living Territory, the commander terminal and the atomic
 * purchase. Mutations live under /api/actions so the global ownership guard
 * applies as well as the per-route check.
 */
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { BUILDING_TYPES } from "@shared/territory";
import { FOCUSES, personaFor, type CommanderSession } from "@shared/commander";
import { DbTerritoryStore } from "./dbStore";
import { TerritoryError } from "./store";
import { starterEnabled } from "../config/environment";
import { build, collect, getOverview } from "./service";
import { OfficerService, getLog, getRoster } from "../officers/service";
import { sharedMapEnabled, territoryMapHandler } from "./mapRead";
import { briefing, respond, starterClaimedReply, threatStatus } from "../commander/engine";
import type { GameState } from "@shared/schema";
import { storage } from "../storage";
import { answerCommanderQuestion, questionFromText } from "../intelligence/commanderAnswers";
import { DEFAULT_SINCE_MS } from "../intelligence/commanderBriefing";
import { shouldAnswerFirst, terminalReply } from "../intelligence/commanderReply";
import { addMessage, gatherContext, getPrefs, history, savePrefs } from "../commander/session";
import { applyDoctrineVoice } from "../commander/genesisVoice";
import { resolveEquippedCommanderIdentity } from "../commander/equippedIdentity";
import { listMemories, recordMemories } from "../commander/memory";
import { listSubplotRecordsFor } from "../war/subplotRecords";
import { viewSubplotWar, type SubplotWarView } from "@shared/subplotWar";
import { buildWelcomeBriefing, deriveMemories, memoriesToMarkdown, type WelcomeBriefing } from "@shared/commanderMemory";
import { PurchaseError, atomicPurchaseEnabled, preparePurchase, reconcilePurchases, submitPurchase } from "../purchase/service";

/** A returning player gets a fresh briefing after this long away. */
const BRIEFING_AFTER_MS = 10 * 60_000;

interface Deps {
  assertPlayerOwnership(req: Request, res: Response, playerId?: string): Promise<string | null>;
  markDirty(): void;
  /** The shared world state (never older than the last write), so a question does not reload every plot. */
  worldState(): Promise<GameState>;
}

const ids = { playerId: z.string().min(1), parcelId: z.string().min(1) };
const buildSchema = z.object({ ...ids, building: z.enum(BUILDING_TYPES), targetLevel: z.number().int().min(1).max(3) });
const starterSchema = z.object({ playerId: z.string().min(1), parcelId: z.string().min(1).nullish() });
const askSchema = z.object({ playerId: z.string().min(1), text: z.string().trim().min(1).max(200), parcelId: z.string().nullish() });
const prefsSchema = z.object({ playerId: z.string().min(1), typing: z.boolean(), sound: z.boolean(), focus: z.enum(FOCUSES).default("balanced") });
// Officer careers (server/officers). A client sends choices only; every rating and effect is worked out on the server.
const officerIds = { playerId: z.string().min(1), officerId: z.string().min(1) };
const DUTY_IDS = [...BUILDING_TYPES, "territory", "garrison"] as const;
const officerSchemas = {
  develop: z.object({ ...officerIds, version: z.number().int(), allocation: z.record(z.string(), z.number().int().min(0).max(60)) }),
  promote: z.object({ ...officerIds, rank: z.number().int().min(1).max(9) }),
  award: z.object(officerIds),
  assign: z.object({ ...officerIds, duty: z.enum(DUTY_IDS), parcelId: z.string().min(1), subParcelId: z.string().min(1).nullish(), replace: z.boolean().optional() }),
  relieve: z.object({ ...officerIds, key: z.string().max(80).optional() }),
  train: z.object({ ...officerIds, course: z.string().max(40), version: z.number().int() }),
  equip: z.object({ ...officerIds, weaponId: z.string().min(1).nullable() }),
};
const submitSchema = z.object({ ...ids, signed: z.array(z.string().max(4000)).length(2) });

function fail(res: Response, error: unknown) {
  if (error instanceof TerritoryError || error instanceof PurchaseError) {
    return res.status(error.status).json({ error: error.message });
  }
  if (error instanceof z.ZodError) return res.status(400).json({ error: "Invalid request" });
  if ((error as { code?: string }).code === "42P01") {
    return res.status(503).json({ error: "Territory tables are not installed on this server yet (migration 0017)" });
  }
  console.error("[territory]", error);
  return res.status(500).json({ error: "Request failed" });
}

export function registerTerritoryRoutes(app: Express, deps: Deps): void {
  if (!db) return;
  const store = new DbTerritoryStore(db);

  /** Ownership-checked handler. */
  const as = <T extends { playerId: string }>(
    schema: z.ZodType<T>,
    source: (req: Request) => unknown,
    run: (input: T) => Promise<unknown>,
    changesWorld = false,
  ) => async (req: Request, res: Response) => {
    try {
      const input = schema.parse(source(req));
      if (!(await deps.assertPlayerOwnership(req, res, input.playerId))) return;
      res.json(await run(input));
      if (changesWorld) deps.markDirty();
    } catch (error) {
      fail(res, error);
    }
  };
  const body = (req: Request) => req.body;
  const params = (req: Request) => ({ ...req.query, playerId: req.params.playerId });

  app.get("/api/territory-map", territoryMapHandler(store, { shared: sharedMapEnabled(process.env), fail }));

  app.get("/api/territory/:playerId", as(
    z.object({ playerId: z.string() }),
    params,
    ({ playerId }) => getOverview(store, playerId, Date.now(), starterEnabled()),
  ));

  app.post("/api/actions/territory/starter", as(starterSchema, body, async ({ playerId, parcelId }) => {
    if (!starterEnabled()) throw new TerritoryError("Free starter territories are not available here", 403);
    const now = Date.now();
    const plot = await store.claimStarter(playerId, parcelId ?? null, now);
    const confirm = starterClaimedReply({ parcelId: plot.id, plotId: plot.plotId });
    await addMessage(playerId, { ts: now, role: "commander", lines: confirm.lines, actions: confirm.actions })
      .catch((e) => console.error("[territory/starter] confirmation not recorded:", e));
    return { parcelId: plot.id, plotId: plot.plotId };
  }, true));

  app.post("/api/actions/territory/build", as(buildSchema, body,
    (i) => build(store, i.playerId, i.parcelId, i.building, i.targetLevel, Date.now()), true));

  app.post("/api/actions/territory/collect", as(z.object(ids), body,
    (i) => collect(store, i.playerId, i.parcelId, Date.now()), true));

  // ── Officer careers (experimental, off by default) ─────────────────────────

  const officers = new OfficerService(db), database = db;
  app.get("/api/officers/:playerId", as(z.object({ playerId: z.string() }), params, ({ playerId }) => getRoster(database, playerId, Date.now())));
  app.get("/api/officers/:playerId/log", as(z.object({ playerId: z.string(), officerId: z.string() }), params, ({ playerId, officerId }) => getLog(database, playerId, officerId)));
  app.post("/api/actions/officers/develop", as(officerSchemas.develop, body, (i) => officers.develop(i)));
  app.post("/api/actions/officers/promote", as(officerSchemas.promote, body, (i) => officers.promote(i)));
  app.post("/api/actions/officers/award", as(officerSchemas.award, body, (i) => officers.award(i)));
  app.post("/api/actions/officers/assign", as(officerSchemas.assign, body, (i) => officers.assign(i)));
  app.post("/api/actions/officers/relieve", as(officerSchemas.relieve, body, (i) => officers.relieve(i)));
  app.post("/api/actions/officers/train", as(officerSchemas.train, body, (i) => officers.train(i)));
  app.post("/api/actions/officers/equip", as(officerSchemas.equip, body, (i) => officers.equip(i)));

  // ── Commander (the Tactical AI Terminal) ───────────────────────────────────

  const contextFor = async (playerId: string, parcelId: string | null | undefined, lastSeenAt: number | null, now: number) =>
    gatherContext(store, playerId, { selectedParcelId: parcelId, lastSeenAt, now, starterEnabled: starterEnabled(), loadWorld: deps.worldState });

  const equippedCommanderFor = (playerId: string) => resolveEquippedCommanderIdentity(playerId, storage);

  app.get("/api/commander/:playerId", as(
    z.object({ playerId: z.string(), parcelId: z.string().optional() }),
    params,
    async ({ playerId, parcelId }): Promise<CommanderSession> => {
      const now = Date.now();
      const { player } = await store.snapshot(playerId);
      const equipped = await equippedCommanderFor(playerId);
      const context = await contextFor(playerId, parcelId, player.lastSeenAt, now);
      // Mark the visit first so a second request cannot write a second briefing.
      await store.touch(playerId, now);
      if (player.lastSeenAt === null || now - player.lastSeenAt > BRIEFING_AFTER_MS) {
        const b = briefing(context);
        await addMessage(playerId, { ts: now, role: "briefing", lines: applyDoctrineVoice(b.lines, equipped.archetype), actions: b.actions });
      }
      return {
        persona: { ...personaFor(context.faction), equippedCommander: equipped.identity },
        history: await history(playerId),
        status: threatStatus(context),
        prefs: await getPrefs(playerId),
      };
    },
  ));

  // ── Commander memory and the welcome-back briefing ──────────────────────────

  /** Derive what the personal Commander should remember from verified state, and record anything new. */
  const rememberFor = async (playerId: string, context: Awaited<ReturnType<typeof contextFor>>, now: number) => {
    const [personal, player] = await Promise.all([storage.getPersonalCommander(playerId), storage.getPlayer(playerId)]);
    const officers = (player?.commanders ?? []).map((o) => ({ id: o.id, name: o.name, tier: o.tier, lockedUntil: o.lockedUntil }));
    await recordMemories(playerId, deriveMemories({
      now,
      commander: personal ? { id: personal.id, name: personal.name, createdAt: personal.createdAt, archetype: personal.archetype } : null,
      context,
      officers,
      equippedOfficerId: player?.commander?.id ?? null,
    }), now);
    return { personal, officers };
  };

  // Read-only for the visit clock: the welcome card is marked seen with welcome-seen, so a reload shows it again.
  app.get("/api/commander/:playerId/welcome", as(
    z.object({ playerId: z.string() }),
    params,
    async ({ playerId }): Promise<{ show: boolean; lastSeenAt: number | null; briefing: WelcomeBriefing }> => {
      const now = Date.now();
      const { player } = await store.snapshot(playerId);
      const context = await contextFor(playerId, null, player.lastSeenAt, now);
      const { personal, officers } = await rememberFor(playerId, context, now);
      const memories = await listMemories(playerId);
      const show = player.lastSeenAt !== null && now - player.lastSeenAt > BRIEFING_AFTER_MS;
      return {
        show,
        lastSeenAt: player.lastSeenAt,
        briefing: buildWelcomeBriefing({
          context, lastSeenAt: player.lastSeenAt, commander: personal, officers, memories,
          // Only this player's own unacknowledged subplot strikes, already reduced to what this side may see.
          subplotWar: (await listSubplotRecordsFor(playerId, { unseenOnly: true }))
            .map((r) => viewSubplotWar(r, playerId)).filter((v): v is SubplotWarView => v !== null),
        }),
      };
    },
  ));

  app.post("/api/actions/commander/welcome-seen", as(z.object({ playerId: z.string() }), body, async ({ playerId }) => {
    await store.touch(playerId, Date.now());
    return { ok: true };
  }));

  app.get("/api/commander/:playerId/memories", as(
    z.object({ playerId: z.string(), format: z.enum(["json", "markdown"]).optional() }),
    params,
    async ({ playerId, format }) => {
      const memories = await listMemories(playerId);
      if (format !== "markdown") return { memories };
      const personal = await storage.getPersonalCommander(playerId);
      return { markdown: memoriesToMarkdown(personal?.name ?? "Your Commander", memories) };
    },
  ));

  app.post("/api/actions/commander/ask", as(askSchema, body, async ({ playerId, text, parcelId }) => {
    const now = Date.now();
    const { player } = await store.snapshot(playerId);
    const equipped = await equippedCommanderFor(playerId);
    const context = await contextFor(playerId, parcelId, player.lastSeenAt, now);
    // The six intelligence questions are answered from the shared service; everything else goes to the rules engine.
    const question = questionFromText(text);
    const reply = question && shouldAnswerFirst(text)
      ? terminalReply(answerCommanderQuestion({
          state: await deps.worldState(), viewerId: playerId, question, now, since: now - DEFAULT_SINCE_MS,
        }))
      : respond(context, text);
    const voicedReply = { ...reply, lines: applyDoctrineVoice(reply.lines, equipped.archetype) };
    await addMessage(playerId, { ts: now, role: "player", lines: [text], actions: [] });
    const message = await addMessage(playerId, { ts: now + 1, role: "commander", lines: voicedReply.lines, actions: voicedReply.actions });
    await store.touch(playerId, now);
    return { message, status: threatStatus(context) };
  }));

  app.post("/api/actions/commander/prefs", as(prefsSchema, body, async ({ playerId, typing, sound, focus }) => {
    const prefs = { typing, sound, focus: focus ?? "balanced" };
    await savePrefs(playerId, prefs);
    return prefs;
  }));

  // ── Atomic land purchase (LocalNet / TestNet) ──────────────────────────────

  const requireAtomic = () => {
    if (!atomicPurchaseEnabled()) throw new PurchaseError("Atomic purchase is not enabled on this server", 403);
  };

  app.post("/api/actions/purchase-atomic/prepare", as(z.object(ids), body, async ({ playerId, parcelId }) => {
    requireAtomic();
    return preparePurchase(playerId, parcelId);
  }, true));

  app.post("/api/actions/purchase-atomic/submit", as(submitSchema, body, async ({ playerId, parcelId, signed }) => {
    requireAtomic();
    return submitPurchase(playerId, parcelId, signed);
  }, true));

  if (atomicPurchaseEnabled()) {
    const sweep = () => reconcilePurchases().catch((e) => console.warn("[purchase] reconcile:", (e as Error).message));
    void sweep();
    setInterval(sweep, 30_000).unref();
  }
}
