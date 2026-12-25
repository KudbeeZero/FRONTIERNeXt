import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { orderedMigrationNames } from "../script/local/migrationOrder";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationDir = path.resolve(here, "../migrations");

describe("migration order with the plot-mint migration", () => {
  it("0019 is the plot mint migration, present once, and runs before Genesis (0020)", () => {
    // Asserts on the real directory. An earlier version appended 0019 when the file was absent,
    // so it still passed with the migration deleted (independent review f11424c, concern 3).
    const plotMintFile = "0019_plot_mint_operations_and_alerts.sql";
    const genesisFile = "0020_commander_genesis_profiles.sql";
    const ordered = orderedMigrationNames(readdirSync(migrationDir));

    expect(ordered.filter(name => name.startsWith("0019_"))).toEqual([plotMintFile]);
    expect(ordered.indexOf(plotMintFile)).toBeGreaterThanOrEqual(0);
    expect(ordered.indexOf(genesisFile)).toBeGreaterThan(ordered.indexOf(plotMintFile));
  });
});
