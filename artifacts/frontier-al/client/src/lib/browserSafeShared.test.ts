import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";

// A value import of a shared module that imports a Node built-in (node:crypto, fs, ...) drags
// polyfills into the browser bundle; node:crypto's crashed the page on load
// ("Cannot read properties of undefined (reading 'slice')"). Type-only imports are erased and safe.
const clientRoot = path.resolve(__dirname, "..");
const sharedRoot = path.resolve(__dirname, "..", "..", "..", "shared");
const NODE_BUILTIN = /from\s+["'](node:[a-z_/]+|crypto|fs|path|os|child_process|stream|buffer)["']/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

function sharedFile(spec: string): string | null {
  for (const ext of [".ts", ".tsx", "/index.ts"]) {
    const f = path.join(sharedRoot, spec + ext);
    if (existsSync(f)) return f;
  }
  return null;
}

/** Shared modules reachable through value imports, followed through shared-to-shared relative imports. */
function nodeImportsReachable(file: string, seen = new Set<string>()): string[] {
  if (seen.has(file)) return [];
  seen.add(file);
  const src = readFileSync(file, "utf8");
  const hits = NODE_BUILTIN.test(src) ? [path.relative(sharedRoot, file)] : [];
  for (const m of src.matchAll(/^import\s+(?!type\b)[^;]*?from\s+["'](\.\/[^"']+)["']/gm)) {
    const next = sharedFile(path.join(path.relative(sharedRoot, path.dirname(file)), m[1]));
    if (next) hits.push(...nodeImportsReachable(next, seen));
  }
  return hits;
}

describe("browser-safe shared imports", () => {
  it("no client file value-imports a shared module that needs a Node built-in", () => {
    const offenders: string[] = [];
    for (const f of walk(clientRoot)) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/^import\s+(?!type\b)[^;]*?from\s+["']@shared\/([^"']+)["']/gm)) {
        const target = sharedFile(m[1]);
        if (!target) continue;
        const hits = nodeImportsReachable(target);
        if (hits.length) offenders.push(`${path.relative(clientRoot, f)} -> @shared/${m[1]} (${hits.join(", ")})`);
      }
    }
    expect(offenders).toEqual([]);
  // Reads every client source file: about 1 s alone, over 5 s once when the whole suite shared the disk.
  }, 30_000);
});
