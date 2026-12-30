// Voices are recorded beforehand (script/voices). Neither the server nor the page may ask a voice service while someone plays.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.(test|spec)\.tsx?$/.test(f) ? [p] : []; });
// The private alpha names the key only to refuse to start with it; that one line is not a use.
const withoutRefusal = (f: string) => { const text = readFileSync(f, "utf8"); return /alpha[\\/]mode\.ts$/.test(f) ? text.replace(/^const FOREIGN = \[[^\]]*\];$/m, "") : text; };
describe("no voice service at run time", () => {
  it.each(["server", "client/src", "shared"])("%s", (dir) => { expect(files(join(import.meta.dirname, "..", dir)).filter((f) => /elevenlabs|xi-api-key/i.test(withoutRefusal(f)))).toEqual([]); });
});
