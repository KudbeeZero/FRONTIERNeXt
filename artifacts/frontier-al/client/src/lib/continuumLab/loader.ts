/**
 * Reads the lab interface. Read-only by construction: `LabGet` takes a path and nothing else, so a
 * write, a body or a header is not expressible. Nothing here throws; every outcome is a value.
 */
import { CONTINUUM_LAB_SCHEMA, LAB_API, LAB_RUN_ID_PATTERN, type LabRunCatalog, type LabStatus } from "@shared/continuumLab";
import { isLabStatus, parseLabCatalog } from "./guards";

export type LabGet = (path: string) => Promise<Response>;

export type StatusResult = { kind: "on"; status: LabStatus } | { kind: "off" } | { kind: "error"; message: string };
export type CatalogResult = { kind: "ok"; catalog: LabRunCatalog } | { kind: "off" } | { kind: "error"; message: string };
/** `raw` is judged by `evaluateLabRun` (through `buildRunView`), never trusted here. */
export type RunResult = { kind: "ok"; raw: unknown } | { kind: "unknown" } | { kind: "off" } | { kind: "error"; message: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function readJson(res: Response): Promise<{ ok: true; body: unknown } | { ok: false }> {
  try { return { ok: true, body: await res.json() }; } catch { return { ok: false }; }
}

export function createLabLoader(get: LabGet) {
  return {
    async status(): Promise<StatusResult> {
      try {
        const res = await get(LAB_API.status);
        if (res.status === 404) return { kind: "off" };
        if (!res.ok) return { kind: "error", message: `The lab answered ${res.status}.` };
        const body = await readJson(res);
        if (!body.ok || !isLabStatus(body.body)) return { kind: "error", message: `The lab status is not a ${CONTINUUM_LAB_SCHEMA} status.` };
        return { kind: "on", status: body.body };
      } catch (e) {
        return { kind: "error", message: message(e) };
      }
    },
    async catalog(): Promise<CatalogResult> {
      try {
        const res = await get(LAB_API.runs);
        if (res.status === 404) return { kind: "off" };
        if (!res.ok) return { kind: "error", message: `The lab answered ${res.status}.` };
        const body = await readJson(res);
        if (!body.ok) return { kind: "error", message: "The run list is not JSON." };
        const parsed = parseLabCatalog(body.body);
        return parsed.ok ? { kind: "ok", catalog: parsed.catalog } : { kind: "error", message: `The run list is not valid: ${parsed.problems[0]}` };
      } catch (e) {
        return { kind: "error", message: message(e) };
      }
    },
    async run(runId: string): Promise<RunResult> {
      if (!LAB_RUN_ID_PATTERN.test(runId)) return { kind: "error", message: "That is not a lab run id." };
      try {
        const res = await get(LAB_API.run(runId));
        if (res.status === 404) return { kind: "unknown" };
        if (!res.ok) return { kind: "error", message: `The lab answered ${res.status}.` };
        const body = await readJson(res);
        return body.ok ? { kind: "ok", raw: body.body } : { kind: "error", message: "The run is not JSON." };
      } catch (e) {
        return { kind: "error", message: message(e) };
      }
    },
  };
}

/** The panel's real getter: same origin (the dev proxy), no session token, no credentials. */
export const fetchLab: LabGet = (path) => fetch(path, { method: "GET", headers: { Accept: "application/json" }, credentials: "omit" });
