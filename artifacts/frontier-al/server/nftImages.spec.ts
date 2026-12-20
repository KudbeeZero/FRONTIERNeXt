import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";
import { ALL_WEAPONS } from "@shared/weapons";
import { FACTION_DEFINITIONS } from "./services/chain/factions";
import { factionImagePath, weaponImagePath } from "./nftImages";

// factions.ts opens the database when imported; only its list of names is needed.
vi.mock("./db", () => ({ db: null }));

/** True when client/public holds a PNG at that web path. */
function isPublicPng(path: string): boolean {
  try {
    const bytes = readFileSync(new URL(`../client/public${decodeURIComponent(path)}`, import.meta.url));
    return bytes.subarray(1, 4).toString("ascii") === "PNG";
  } catch {
    return false;
  }
}

const missing = (paths: string[]) => paths.filter((p) => !isPublicPng(p));

describe("NFT picture addresses", () => {
  it("has a picture for every faction", () => {
    expect(FACTION_DEFINITIONS.length).toBeGreaterThan(0);
    expect(missing(FACTION_DEFINITIONS.map((f) => factionImagePath(f.name)))).toEqual([]);
  });

  it("has a picture for every weapon category", () => {
    const categories = [...new Set(ALL_WEAPONS.map((w) => w.category))];
    expect(missing(categories.map(weaponImagePath))).toEqual([]);
  });
});
