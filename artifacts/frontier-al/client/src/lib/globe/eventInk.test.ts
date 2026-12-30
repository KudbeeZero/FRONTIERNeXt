import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { eventInk } from "./eventInk";

const L = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const source = readFileSync(new URL("../../components/game/GlobeEventOverlays.tsx", import.meta.url), "utf8");

it("is readable for every event colour, and the card uses it for its quiet words", () => {
  const colours = [...new Set([...source.matchAll(/"(#[0-9a-f]{6})"/gi)].map((m) => m[1]))];
  expect(colours.length).toBeGreaterThan(5);
  // The card is rgba(2,4,14,.82); #30333a is it over a bright part of the planet.
  for (const c of colours) expect((L(eventInk(c)) + 0.05) / (L("#30333a") + 0.05), c).toBeGreaterThanOrEqual(4.5);
  expect(source).not.toMatch(/color: `\$\{color\}(99|60)`/);
});
