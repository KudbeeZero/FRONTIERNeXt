import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

// The CSP allows fonts and styles only from 'self', and a blocked stylesheet showed up as the
// boot-failure detail on slow first loads. Fonts must be served by the game itself.
const root = path.resolve(__dirname, "..", "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("self-hosted fonts", () => {
  it("no page or stylesheet loads fonts from a third-party host", () => {
    for (const f of ["index.html", "src/components/game/hud/hud.css", "src/index.css"]) {
      expect(read(f), f).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    }
  });
  it("every family the UI names is declared, and every declared file exists", () => {
    const css = read("src/fonts.css");
    for (const family of ["Orbitron", "Chakra Petch", "Inter Variable", "JetBrains Mono Variable"]) {
      expect(css).toContain(`font-family: '${family}'`);
    }
    const urls = [...css.matchAll(/url\((\/fonts\/[^)]+)\)/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThanOrEqual(10);
    for (const u of urls) expect(existsSync(path.join(root, "public", u)), u).toBe(true);
    expect(read("src/main.tsx")).toMatch(/import "\.\/fonts\.css"/);
  });
});
