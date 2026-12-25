import { describe, expect, it } from "vitest";
import { terrainOf } from "@shared/territory";
import { rat, toText } from "./exact";
import { exactRates } from "./oracle";
import { causeOf } from "./units";

describe("why a rate does not fit micro-units per day", () => {
  it("float noise: the rules say 7.008 a minute, float64 does not", () => {
    const r = exactRates({ headquarters: 3, mine: 1 }, terrainOf("forest", 73)).iron;
    expect(toText(r)).toBe("876/125");
    expect(causeOf(r)).toBe("float-noise");
  });
  it("a finer scale: more places than a micro-unit per day holds", () => expect(causeOf(rat(1n, 10n ** 10n))).toBe("finer-scale"));
  it("a power shortage is still float noise when the quotient terminates; a seventh does not", () => {
    const r = exactRates({ headquarters: 1, mine: 1, warehouse: 1 }, terrainOf("plains", 100)).crystal;
    expect(causeOf(r)).toBe("float-noise"); // supply 10 = demand 10: powered
    const short = exactRates({ headquarters: 1, mine: 1, warehouse: 1, farm: 1 }, terrainOf("plains", 70)).iron;
    expect(toText(short)).toBe("56/15");
    expect(causeOf(short)).toBe("float-noise"); // 56/15 a minute is exactly 5,376,000,000 micro-units a day
    expect(causeOf(rat(1n, 7n))).toBe("non-terminating");
  });
});
