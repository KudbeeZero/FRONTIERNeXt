import { describe, expect, it } from "vitest";
import { BASELINE_CONCURRENT_ATTACKS, commandAuthority, validateCommanderName } from "./personalCommander";

describe("personal Commander names", () => {
  it("accepts plain names and tidies whitespace", () => {
    expect(validateCommanderName("  Ada   Voss ")).toEqual({ ok: true, name: "Ada Voss" });
    expect(validateCommanderName("Zoë-9")).toEqual({ ok: true, name: "Zoë-9" });
    expect(validateCommanderName("名前")).toEqual({ ok: true, name: "名前" });
  });
  it("rejects empty, short, long and non-string input", () => {
    for (const bad of ["", " ", "A", "x".repeat(25), null, undefined, 7, {}]) expect(validateCommanderName(bad).ok).toBe(false);
  });
  it("treats stored text as data: no markup, links, control characters or leading punctuation", () => {
    for (const bad of ["<b>Hi</b>", "Ada <script>", "[a](http://x)", "a`b`", "Ada\u0000Voss", "Ada\nVoss\u202e", "-Ada", "javascript:1;"]) {
      const r = validateCommanderName(bad);
      if (r.ok) expect(r.name).not.toMatch(/[<>`\[\]\u0000-\u001f\u202e;:]/);
    }
    expect(validateCommanderName("<b>Hi</b>").ok).toBe(false);
    expect(validateCommanderName("[a](http://x)").ok).toBe(false);
  });
  it("counts characters, not UTF-16 units", () => {
    expect(validateCommanderName("😀😀".repeat(1)).ok).toBe(false); // emoji are not letters
    expect(validateCommanderName("ab").ok).toBe(true);
  });
});

describe("who may attack", () => {
  it("a free player with no Officer but a named Commander may attack, at the baseline concurrency", () => {
    expect(commandAuthority({ isAI: false, officerCount: 0, hasPersonalCommander: true })).toEqual({ canAttack: true, blocker: null, basedOnPersonalCommander: true });
    expect(BASELINE_CONCURRENT_ATTACKS).toBe(1);
  });
  it("still blocks a human with neither", () => {
    expect(commandAuthority({ isAI: false, officerCount: 0, hasPersonalCommander: false })).toMatchObject({ canAttack: false, blocker: "no_commander" });
  });
  it("Officer owners are unchanged, with or without a personal Commander", () => {
    expect(commandAuthority({ isAI: false, officerCount: 2, hasPersonalCommander: false })).toMatchObject({ canAttack: true, basedOnPersonalCommander: false });
    expect(commandAuthority({ isAI: false, officerCount: 1, hasPersonalCommander: true })).toMatchObject({ canAttack: true, basedOnPersonalCommander: false });
  });
  it("AI factions never needed a Commander", () => {
    expect(commandAuthority({ isAI: true, officerCount: 0, hasPersonalCommander: false }).canAttack).toBe(true);
  });
});
