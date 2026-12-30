// What a doctrine is said to be good at must agree with the leanings the server gives it (Kilo VR-09).
import { describe, expect, it } from "vitest";
import { ARCHETYPES, ARCHETYPE_BIASES, TRAIT_ORDER } from "@shared/commanderGenesisCatalog";
import { DOCTRINES } from "@shared/doctrines";
const TRAIT: Record<string, (typeof TRAIT_ORDER)[number]> = { command: "LDR", leadership: "LDR", loyalty: "LOY", tactics: "TAC", intelligence: "INT", insight: "INT", adaptation: "ADP", offense: "AGG", resolve: "RES", resilience: "RES", engineering: "ENG", logistics: "LOG", diplomacy: "DIP" };
describe("doctrine focus", () => {
  it.each(ARCHETYPES)("%s only names what it leans towards", (id) => {
    const words = DOCTRINES[id].focus.toLowerCase().split(" · "); expect(words).toHaveLength(3);
    for (const w of words) { expect(Object.keys(TRAIT), w).toContain(w); expect(ARCHETYPE_BIASES[id][TRAIT_ORDER.indexOf(TRAIT[w])], w).toBeGreaterThan(0); }
  });
});
