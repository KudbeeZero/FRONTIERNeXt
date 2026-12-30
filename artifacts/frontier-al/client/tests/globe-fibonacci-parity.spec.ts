/**
 * globe-fibonacci-parity.spec.ts
 *
 * The load-bearing §4.1 invariant (docs/globe/SCOPE_BRIEF.md): the client
 * regenerates plot positions at runtime for rendering + picking, while the
 * server seeds and persists them. The two generators are SEPARATE
 * implementations that MUST agree — if they drift, every tile renders in the
 * wrong place and clicks select the wrong parcel.
 *
 * This test (previously missing) pins client ≡ server: same count, same
 * ordering, same (plotId, lat, lng) for every plot.
 */
import { describe, it, expect } from "vitest";
import { generateFibonacciSphere as clientGen } from "../src/lib/globe/globeUtils";
import {
  GOLDEN_ANGLE,
  POLAR_EXCLUSION_LAT as CLIENT_POLAR,
  PLOT_COUNT,
} from "../src/lib/globe/globeConstants";
import {
  generateFibonacciSphere as serverGen,
  POLAR_EXCLUSION_LAT as SERVER_POLAR,
} from "../../server/sphereUtils";

describe("Fibonacci sphere client ≡ server parity", () => {
  it("shares the constants both generators depend on", () => {
    expect(GOLDEN_ANGLE).toBe(Math.PI * (3 - Math.sqrt(5)));
    expect(CLIENT_POLAR).toBe(SERVER_POLAR);
  });

  // Counts large enough that polar exclusion still yields exactly `count` plots
  // (tiny counts are degenerate — the spiral endpoints fall on the excluded
  // poles). PLOT_COUNT is the real production distribution rendered + picked.
  for (const count of [50, 1000, PLOT_COUNT]) {
    it(`produces identical (plotId, lat, lng) for count=${count}`, () => {
      const client = clientGen(count);
      const server = serverGen(count);

      // Same number of accepted plots (polar exclusion applied identically).
      expect(client.length).toBe(server.length);
      expect(client.length).toBe(count);

      // Every plot, every field, exactly equal: index ordering and plotId must match (off by one = the wrong parcel is
      // selected in production), and the same formulas give the same floats, so even a subtle drift trips the guard.
      // One assertion at the end: 84,000 separate ones took longer than the computing and timed out on a busy machine.
      const wrong: unknown[] = [];
      for (let i = 0; i < count; i++) {
        const c = client[i], s = server[i];
        if (c.plotId !== i + 1 || !Object.is(c.plotId, s.plotId) || !Object.is(c.lat, s.lat) || !Object.is(c.lng, s.lng)) wrong.push({ i, client: c, server: s });
      }
      expect(wrong).toEqual([]);
    });
  }

  it("keeps every plot inside the playable latitude band (no polar leak)", () => {
    const client = clientGen(PLOT_COUNT);
    expect(client).toHaveLength(PLOT_COUNT);
    expect(client.filter((p) => !(Math.abs(p.lat) <= CLIENT_POLAR && p.lng >= -180 && p.lng <= 180))).toEqual([]);
  });
});
