/**
 * Standalone Continuum Lab preview: only the read-only lab router, on 127.0.0.1:5110 by default.
 * No database, no chain, no game server; the shared server on :5000 is never touched.
 *
 *   CONTINUUM_LOCAL_LAB=true APP_ENV=local node node_modules/tsx/dist/cli.mjs script/continuum-lab-preview.ts
 *
 * Then run Vite with CONTINUUM_LAB_API=http://127.0.0.1:5110 so it proxies /api/dev/continuum here.
 */
import express from "express";
import { continuumLabEnabled } from "@shared/continuumLab";
import { previewPort, registerContinuumLabRoutes } from "../server/continuumLab/routes";

const port = previewPort(process.env);
if (!continuumLabEnabled(process.env, true)) {
  console.error("[continuum-lab] refusing to start: set CONTINUUM_LOCAL_LAB=true and APP_ENV=local (and not NODE_ENV=production).");
  process.exit(1);
}
const app = express();
registerContinuumLabRoutes(app);
app.use((_req, res) => void res.status(404).json({ error: "Not found" }));
app.listen(port, "127.0.0.1", () => {
  const served = process.env.CONTINUUM_LAB_RUNS_DIR ? "recorded experiment runs + TEST FIXTURE runs" : "TEST FIXTURE runs only";
  console.log(`[continuum-lab] read-only preview on http://127.0.0.1:${port}/api/dev/continuum (${served})`);
});
