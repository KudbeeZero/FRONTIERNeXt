import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { orderedMigrationNames } from "../script/local/migrationOrder";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationDir = path.resolve(here, "../migrations");

describe("migration order with the open plot-mint PR", () => {
  it("reserves 0019 for plot mint operations and runs Genesis as 0020", () => {
    const currentFiles = readdirSync(migrationDir);
    const withOpenPr = orderedMigrationNames([
      ...currentFiles,
      "0019_plot_mint_operations_and_alerts.sql",
    ]);

    expect(withOpenPr.filter(name => name.startsWith("0019_"))).toEqual([
      "0019_plot_mint_operations_and_alerts.sql",
    ]);
    expect(withOpenPr).toContain("0020_commander_genesis_profiles.sql");
  });
});
