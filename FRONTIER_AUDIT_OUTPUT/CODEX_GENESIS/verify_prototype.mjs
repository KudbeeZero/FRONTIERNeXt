import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("./DNA_PROFILE_PROTOTYPE.html", import.meta.url), "utf8");
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
assert.equal(scripts.length, 1, "prototype should have one inline script");
new Function(scripts[0][1]);
assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=["']https?:/i, "prototype should not load external assets");
assert.match(html, /INDEPENDENT PROTOTYPE/);
assert.match(html, /Legacy \/ DNA not seeded/);
assert.match(html, /name="viewport"/);
console.log("Prototype checks passed: inline script syntax, no external assets, isolated scope labels, and viewport metadata.");
