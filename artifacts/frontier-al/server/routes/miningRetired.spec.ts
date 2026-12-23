/**
 * Per-plot mining is retired for human players (owner decision 2026-12-23): production,
 * rare drops and upgrades live in Base Management. The route must refuse without
 * touching storage; AI factions mine through storage directly, not through HTTP.
 */
import { describe, it, expect } from "vitest";
import { mineRetiredHandler, MINING_MOVED_TO_BASE } from "./miningRetired";

function makeRes() {
  let statusCode = 200;
  let body: unknown;
  const res = {
    status(c: number) { statusCode = c; return res; },
    json(b: unknown) { body = b; return res; },
  };
  return { res: res as never, get: () => ({ statusCode, body }) };
}

describe("retired plot mining route", () => {
  it("answers 410 with a pointer to the base and a stable code", () => {
    const r = makeRes();
    mineRetiredHandler({} as never, r.res);
    const { statusCode, body } = r.get();
    expect(statusCode).toBe(410);
    expect(body).toMatchObject({ code: MINING_MOVED_TO_BASE, error: expect.stringMatching(/base/i) });
  });
});
