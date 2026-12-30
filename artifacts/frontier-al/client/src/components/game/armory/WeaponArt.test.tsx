import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ALL_WEAPONS } from "@shared/weapons/index";
import { weaponPicture } from "./WeaponArt";

const file = (id: string) => path.join(import.meta.dirname, "../../../../public", weaponPicture(id));

describe("weapon pictures", () => {
  it("every weapon in the catalogue has its own", () => {
    expect(ALL_WEAPONS.length).toBeGreaterThan(40);
    expect(ALL_WEAPONS.filter((w) => !existsSync(file(w.id))).map((w) => w.id)).toEqual([]);
  });
  it("they stay small enough to load a whole page of", () => {
    const sizes = ALL_WEAPONS.map((w) => statSync(file(w.id)).size);
    expect(Math.max(...sizes)).toBeLessThan(90_000);
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThan(2_000_000);
  });
});
