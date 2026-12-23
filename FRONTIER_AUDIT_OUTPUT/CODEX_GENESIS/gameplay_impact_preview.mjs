import { createRequire } from "node:module";
import { weightedModifierBasisPoints } from "./genesis_math.ts";

const require = createRequire(import.meta.url);
const phase10 = require("../PHASE10/phase10_model.js");

export const GAMEPLAY_DOMAINS = Object.freeze({
  mining_efficiency: Object.freeze({ traits: Object.freeze({ ENG: 2, LOG: 2, RES: 1 }), interpretation: "relative extraction throughput" }),
  construction: Object.freeze({ traits: Object.freeze({ ENG: 2, LOG: 2, ADP: 1 }), interpretation: "relative build throughput" }),
  terraforming: Object.freeze({ traits: Object.freeze({ ENG: 1, ADP: 2, RES: 1 }), interpretation: "relative terraforming throughput" }),
  resource_logistics: Object.freeze({ traits: Object.freeze({ LOG: 2, INT: 1, ADP: 1 }), interpretation: "relative resource handling" }),
  defense: Object.freeze({ traits: Object.freeze({ TAC: 2, LDR: 1, RES: 1 }), interpretation: "relative defensive readiness" }),
  offensive_strategy: Object.freeze({ traits: Object.freeze({ AGG: 2, TAC: 1, INT: 1 }), interpretation: "relative offensive readiness" }),
  intelligence: Object.freeze({ traits: Object.freeze({ INT: 2, TAC: 1, ADP: 1 }), interpretation: "relative intelligence readiness" }),
  diplomacy: Object.freeze({ traits: Object.freeze({ DIP: 2, LDR: 1, INT: 1 }), interpretation: "relative diplomacy readiness" }),
  faction_participation: Object.freeze({ traits: Object.freeze({ LOY: 2, DIP: 1, LDR: 1 }), interpretation: "relative faction participation" }),
  subplot_management: Object.freeze({ traits: Object.freeze({ ENG: 1, LOG: 1, LDR: 1, ADP: 1 }), interpretation: "relative subplot administration" }),
});

const ARCHETYPES = Object.freeze(["sentinel", "phantom", "reaper", "architect", "diplomat"]);
const BASELINE_INDEX = 100;
const MAX_MODIFIER_BP = 800;

function scoreProfile(dna) {
  if (!Array.isArray(dna) || dna.length !== 10) throw new TypeError("each Commander profile must contain ten traits");
  if (dna.reduce((sum, value) => sum + value, 0) !== 500) throw new RangeError("each Commander profile must total 500 DNA points");
  if (dna.some((value) => !Number.isInteger(value) || value < 10 || value > 90)) throw new RangeError("each trait must be an integer from 10 through 90");
  const domains = Object.fromEntries(Object.entries(GAMEPLAY_DOMAINS).map(([domain, proposal]) => {
    const modifierBp = weightedModifierBasisPoints(dna, proposal.traits);
    if (Math.abs(modifierBp) > MAX_MODIFIER_BP) throw new RangeError("proposed impact exceeded the DNA modifier cap");
    return [domain, {
      modifier_bp: modifierBp,
      efficiency_index: Math.round(BASELINE_INDEX * (1 + modifierBp / 10_000) * 100) / 100,
    }];
  }));
  return { dna: [...dna], domains };
}

export function simulateGameplayImpact() {
  const archetypes = Object.fromEntries(ARCHETYPES.map((name) => {
    const dna = phase10.DNA[name];
    if (!dna) throw new Error(`missing accepted Commander profile: ${name}`);
    return [name, scoreProfile(dna)];
  }));
  const control = scoreProfile(Array(10).fill(50));
  return {
    model_version: "genesis-impact-preview/1",
    generator_version: 1,
    simulation_only: true,
    live_modifiers_enabled: false,
    baseline_index: BASELINE_INDEX,
    modifier_cap_bp: MAX_MODIFIER_BP,
    domains: GAMEPLAY_DOMAINS,
    control,
    archetypes,
  };
}
