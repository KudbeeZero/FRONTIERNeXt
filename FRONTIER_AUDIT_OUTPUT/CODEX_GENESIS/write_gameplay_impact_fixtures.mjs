import { writeFile } from "node:fs/promises";
import { simulateGameplayImpact } from "./gameplay_impact_preview.mjs";

const target = new URL("./gameplay_impact_fixtures.json", import.meta.url);
await writeFile(target, `${JSON.stringify(simulateGameplayImpact(), null, 2)}\n`, "utf8");
console.log("Wrote deterministic simulation-only Commander gameplay fixture.");
