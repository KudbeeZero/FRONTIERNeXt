import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { orderedMigrationNames } from "../script/local/migrationOrder";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationDir = path.resolve(here, "../migrations");

describe("migration order with the open plot-mint PR", () => {
  it("reserves 0019 for plot mint operations and runs Genesis as 0020", () => {
    // 0019 is on this branch, so the tree may already contain it. Add it only when absent,
    // otherwise the list holds two 0019 files and the single-file expectation fails.
    const plotMintFile = "0019_plot_mint_operations_and_alerts.sql";
    const currentFiles = readdirSync(migrationDir);
    const withOpenPr = orderedMigrationNames(
      currentFiles.includes(plotMintFile) ? currentFiles : [...currentFiles, plotMintFile],
    );

    expect(withOpenPr.filter(name => name.startsWith("0019_"))).toEqual([
      "0019_plot_mint_operations_and_alerts.sql",
    ]);
    expect(withOpenPr).toContain("0020_commander_genesis_profiles.sql");
  });
});
