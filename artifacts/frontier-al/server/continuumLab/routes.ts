/**
 * Continuum Lab read-only API (`continuum-lab/1`, see shared/continuumLab.ts).
 *
 * Three GET paths, no compute endpoint, no write method. Every request is re-checked against the gate
 * (CONTINUUM_LOCAL_LAB=true, APP_ENV=local, not production, loopback request with a local Host and
 * Origin); otherwise every lab path answers 404. This module never touches the database, storage or
 * the chain, so it can also run alone in the preview (script/continuum-lab-preview.ts).
 *
 * Runs come from a `LabRunSource`. Today the only source is the TEST FIXTURE set; recorded runs of the
 * actual engine are a separate source, so synthetic and actual results never share a list entry and
 * each run states its own provenance.
 */
import express, { type Express, type Request, type Response, type Router } from "express";
import {
  CONTINUUM_LAB_SCHEMA,
  LAB_RUN_ID_PATTERN,
  continuumLabEnabled,
  evaluateLabRun,
  type LabRun,
  type LabRunCatalog,
  type LabStatus,
} from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_RUNS } from "@shared/continuumLabFixtures";
import { isLocalRequest } from "../config/environment";
import { labRunSourceFromEnv } from "./recordedRuns";

type Env = Record<string, string | undefined>;

export interface LabRunSource {
  runs(): readonly LabRun[];
  engine(): LabStatus["engine"];
}

/** The seven deliberate TEST FIXTURE runs. No engine is involved. */
export function fixtureRunSource(): LabRunSource {
  return {
    runs: () => LAB_TEST_FIXTURE_RUNS,
    engine: () => ({
      available: false,
      provenance: "fixture",
      engineSha: null,
      reason: "No external engine is connected; only TEST FIXTURE runs are served.",
    }),
  };
}

export function createContinuumLabRouter(opts: { env?: () => Env; source: LabRunSource }): Router {
  const env = opts.env ?? (() => process.env);
  const router = express.Router();

  router.use((req: Request, res: Response, next) => {
    const local = isLocalRequest({ remoteAddress: req.socket.remoteAddress, host: req.headers.host, origin: req.headers.origin });
    if (!continuumLabEnabled(env(), local)) return void res.status(404).json({ error: "Not found" });
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Only runs whose shape is continuum-lab/1 are ever served.
  const servable = () => opts.source.runs().filter((r) => evaluateLabRun(r).verdict !== "INVALID");

  router.get("/status", (_req, res) => {
    const body: LabStatus = {
      schema: CONTINUUM_LAB_SCHEMA,
      enabled: true,
      scope: "local-only",
      computeEndpoint: false,
      engine: opts.source.engine(),
      runCount: servable().length,
    };
    res.json(body);
  });

  router.get("/runs", (_req, res) => {
    const body: LabRunCatalog = {
      schema: CONTINUUM_LAB_SCHEMA,
      runs: servable().map((r) => ({
        runId: r.runId,
        fixture: r.fixture,
        horizon: r.horizon,
        status: r.status,
        continuumProvenance: r.continuum.provenance,
      })),
    };
    res.json(body);
  });

  router.get("/runs/:runId", (req, res) => {
    const id = req.params.runId;
    const run = LAB_RUN_ID_PATTERN.test(id) ? servable().find((r) => r.runId === id) : undefined;
    if (!run) return void res.status(404).json({ error: "Unknown run" });
    res.json(run);
  });

  // Anything else under the lab, of any method, does not exist: there is no compute endpoint.
  router.use((_req, res) => void res.status(404).json({ error: "Not found" }));
  return router;
}

/** Default source: recorded runs from CONTINUUM_LAB_RUNS_DIR plus the TEST FIXTURE runs, or the fixtures alone. */
export function registerContinuumLabRoutes(app: Express, source?: LabRunSource): void {
  const resolved = source ?? labRunSourceFromEnv(process.env);
  app.use("/api/dev/continuum", createContinuumLabRouter({ source: resolved }));
}

/** The standalone preview's port: 5110 unless set, never the shared game port. */
export function previewPort(env: Env): number {
  const raw = env.CONTINUUM_LAB_PORT ?? "5110";
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`Invalid CONTINUUM_LAB_PORT "${raw}"`);
  if (port === 5000) throw new Error("The lab preview must not use port 5000 (the shared game server).");
  return port;
}
