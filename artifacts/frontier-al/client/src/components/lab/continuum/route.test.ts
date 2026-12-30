import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const clientSrc = path.resolve(__dirname, "..", "..", "..");
const app = readFileSync(path.join(clientSrc, "App.tsx"), "utf8");

describe("the /lab/continuum route", () => {
  it("is one lazy import and one route, before the catch-all and outside the wallet provider", () => {
    // lazyPart: React.lazy that also survives an update under an open tab (lib/missingPart.ts, tested there).
    expect(app).toMatch(/import \{ lazyPart \} from "@\/lib\/missingPart";/);
    expect((app.match(/path="\/lab\/continuum"/g) ?? []).length).toBe(1);
    expect((app.match(/components\/lab\/continuum\/TerritoryLabPage/g) ?? []).length).toBe(1);
    expect(app).toMatch(/const\s+\w+\s*=\s*(IN_ALPHA \? NotFound : )?lazyPart\(\(\)\s*=>\s*import\("@\/components\/lab\/continuum\/TerritoryLabPage"\)\)/);
    const route = app.indexOf('path="/lab/continuum"');
    expect(route).toBeGreaterThan(app.indexOf('path="/mission-control"'));
    expect(route).toBeLessThan(app.indexOf("<WalletProvider autoAuth"));
  });
  it("the lab imports nothing from the game HUD, the wallet or the chain", () => {
    for (const dir of [path.join(clientSrc, "components", "lab", "continuum"), path.join(clientSrc, "lib", "continuumLab")]) {
      for (const f of readdirSync(dir).filter((n) => /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) && n !== "testSupport.ts")) {
        const src = readFileSync(path.join(dir, f), "utf8");
        expect(src, f).not.toMatch(/components\/game|WalletContext|use-wallet|services\/chain|queryClient|authToken/);
      }
    }
  });
});
