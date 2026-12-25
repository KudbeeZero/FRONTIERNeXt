import { describe, expect, it } from "vitest";
import { settle, terrainOf, type BaseState } from "@shared/territory";
import { R, add, eq, exactOf, fromDecimal, mul, rat, sub, toNumber, toText, floorOf } from "./exact";
import { oracle } from "./oracle";
import { attribute } from "./attribute";

const T0 = Date.UTC(2027, 0, 1);
const base = (over: Partial<BaseState> = {}): BaseState => ({ buildings: { headquarters: 3, mine: 1, power_plant: 1, warehouse: 3 }, construction: null, stock: { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 }, accruedAt: T0, rewardProgress: 0, ...over });
const HOUR = 3_600_000;

describe("exact rationals", () => {
  it("decimal text, exact double values and arithmetic", () => {
    expect(toText(add(fromDecimal("0.1"), fromDecimal("0.2")))).toBe("3/10");
    expect(eq(exactOf(0.1 + 0.2), fromDecimal("0.3"))).toBe(false);
    expect(toText(exactOf(0.5))).toBe("1/2");
    expect(toText(sub(rat(1n, 3n), rat(1n, 2n)))).toBe("-1/6");
    expect(floorOf(rat(-1n, 2n))).toBe(-1n);
  });
  it("converts to the nearest double, also for terms beyond 2^53", () => {
    for (const x of [0.1, 1 / 3, 1900, 416.32, 2.4999999999999885, 1e-12, 123456789.123]) expect(toNumber(exactOf(x))).toBe(x);
    const big = 10n ** 30n;
    expect(toNumber(rat(big + 1n, 3n * big))).toBe(1 / 3);
  });
});

describe("the event-ordered oracle agrees with the game's rules", () => {
  const terrain = terrainOf("plains", 70);
  it("splits at the millisecond a construction completes", () => {
    const start = base({ construction: { type: "mine", level: 2, startedAt: T0 - 1, completesAt: T0 + 12_345 } });
    const end = T0 + HOUR;
    const o = oracle(start, terrain, end);
    const f = settle(start, terrain, end);
    expect(o.buildings.mine).toBe(2);
    expect(Math.abs(toNumber(o.stock.iron) - f.stock.iron)).toBeLessThan(1e-9);
    // Rounding the completion to the hour would give a different amount.
    const rounded = oracle(base({ construction: { ...start.construction!, completesAt: T0 + HOUR } }), terrain, end);
    expect(eq(rounded.stock.iron, o.stock.iron)).toBe(false);
  });
  it.each([["increase", 2], ["decrease", 0.5]])("a rate %s during a dormant period divides the interval", (_n, factor) => {
    const end = T0 + 4 * HOUR;
    const o = oracle(base(), terrain, end, [{ atMs: T0 + HOUR, terrain: { ...terrain, yield: factor } }]);
    const split = settle(settle(base(), terrain, T0 + HOUR), { ...terrain, yield: factor }, end);
    expect(Math.abs(toNumber(o.stock.iron) - split.stock.iron)).toBeLessThan(1e-9);
  });
  it("an expiring boost divides the interval twice", () => {
    const end = T0 + 3 * HOUR;
    const o = oracle(base(), terrain, end, [{ atMs: T0 + HOUR, terrain: { ...terrain, yield: 2 } }, { atMs: T0 + 2 * HOUR, terrain }]);
    const hour = oracle(base(), terrain, T0 + HOUR).stock.iron;
    expect(eq(o.stock.iron, mul(hour, rat(4n)))).toBe(true);
  });
  it("RESEARCH: settle() given only the current yield applies it to the whole unsettled period", () => {
    const end = T0 + 4 * HOUR;
    const halvedAtTheLastHour = [{ atMs: end - HOUR, terrain: { ...terrain, yield: 0.5 } }];
    const expected = toNumber(oracle(base(), terrain, end, halvedAtTheLastHour).stock.iron);
    const onRead = settle(base(), { ...terrain, yield: 0.5 }, end).stock.iron;
    expect(expected / onRead).toBeCloseTo(1.75, 9); // three full hours and one halved, against four halved
  });
});

describe("attribution uses no chosen tolerance", () => {
  const cap = 1900;
  const at = (candidate: string | null, reference: number, oracleValue: string | null) =>
    attribute({ candidate: candidate === null ? null : fromDecimal(candidate), reference, oracle: oracleValue === null ? null : fromDecimal(oracleValue), magnitude: cap, operations: 16 });
  it("EXACT only for the identical value", () => expect(at("1880.5", 1880.5, "1880.5").outcome).toBe("EXACT"));
  it("FLOAT_REPRESENTATION when the exact value's nearest double is Frontier's", () => expect(at("416.32", 416.32, "416.32").outcome).toBe("FLOAT_REPRESENTATION"));
  it("FLOAT_REPRESENTATION for accumulation inside the derived error bound", () => {
    expect(at("19.6", 1900 - 1880.4, "19.6").outcome).toBe("FLOAT_REPRESENTATION");
  });
  it("a drift the old 1e-9 tolerance accepted is not representation", () => {
    expect(at("1880.400000001", 1880.4, "1880.4").outcome).toBe("RULE_DIVERGENCE"); // the engine is off the rules
    expect(at("1880.4", 1880.400000001, "1880.4").outcome).toBe("RULE_DIVERGENCE"); // Frontier is off the rules
  });
  it("UNEXPLAINED when neither side matches the oracle, there is no oracle, or a side is missing", () => {
    expect(at("1", 2, "3").outcome).toBe("UNEXPLAINED");
    expect(at("1", 2, null).outcome).toBe("UNEXPLAINED");
    expect(at(null, 2, "2").outcome).toBe("UNEXPLAINED");
  });
  it("records the whole-unit economic result separately: a tiny residual can still move a unit", () => {
    const r = at("20", 19.999999999999996, "20");
    expect(r.outcome).toBe("FLOAT_REPRESENTATION");
    expect(r.wholeUnits).toEqual({ candidate: "20", reference: "19", differ: true });
    expect(r.candidate).toBe("20/1");
    expect(r.referenceDecimal).toBe("19.999999999999996");
  });
});
