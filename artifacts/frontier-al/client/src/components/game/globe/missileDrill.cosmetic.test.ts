/**
 * Invariant 15 (AI civilization plan §6): a missile drill is cosmetic. It may draw on the globe, but nothing on its
 * render path may reach the server, a socket or persistent storage, so a drill can never damage, charge or record anything.
 *
 * Static guard: the MissileDrill component's own body, plus every file reachable by import from WeaponScene (what
 * the drill renders), must contain none of the side-effect patterns below. A new import that brings in a network or
 * storage call fails this test.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const APP = path.resolve(__dirname, "../../../../..");
const CLIENT_SRC = path.join(APP, "client/src");
const SHARED = path.join(APP, "shared");

export const SIDE_EFFECTS: [string, RegExp][] = [
  ["fetch", /\bfetch\s*\(/],
  ["apiRequest", /\bapiRequest\b/],
  ["XMLHttpRequest", /\bXMLHttpRequest\b/],
  ["sendBeacon", /\bsendBeacon\b/],
  ["WebSocket", /\bnew\s+WebSocket\b/],
  ["socket send/emit", /\.(send|emit)\s*\(/],
  ["react-query mutation", /\buseMutation\b|\bqueryClient\b/],
  ["storage write", /\b(localStorage|sessionStorage)\.(setItem|removeItem|clear)\b/],
  ["indexedDB", /\bindexedDB\b/],
];

const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(CLIENT_SRC, spec.slice(2));
  else if (spec.startsWith("@shared/")) base = path.join(SHARED, spec.slice(8));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null; // packages (three, react, @react-three/fiber) are rendering libraries, not app code
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) if (existsSync(c) && !c.endsWith(path.sep) && /\.(ts|tsx)$/.test(c)) return c;
  return null;
}

export function importClosure(entry: string): string[] {
  const seen = new Set<string>(); const stack = [entry];
  while (stack.length) {
    const f = stack.pop()!; if (seen.has(f)) continue; seen.add(f);
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/^\s*import\s+(?!type\b)[^"']*?from\s+["']([^"']+)["']/gm)) { const r = resolveImport(f, m[1]); if (r) stack.push(r); }
  }
  return [...seen].sort();
}

export const findSideEffects = (src: string) => SIDE_EFFECTS.filter(([, re]) => re.test(strip(src))).map(([n]) => n);

describe("missile drills are cosmetic (invariant 15)", () => {
  const layer = path.join(CLIENT_SRC, "components/game/globe/LiveWeaponLayer.tsx");

  it("the MissileDrill component body has no network, socket or storage call", () => {
    const src = readFileSync(layer, "utf8");
    const start = src.indexOf("function MissileDrill(");
    const end = src.indexOf("export function LiveWeaponLayer");
    expect(start).toBeGreaterThan(-1); expect(end).toBeGreaterThan(start);
    expect(findSideEffects(src.slice(start, end))).toEqual([]);
  });

  it("nothing the drill renders (WeaponScene and everything it imports) has a network, socket or storage call", () => {
    const files = importClosure(path.join(CLIENT_SRC, "components/game/weapons/WeaponScene.tsx"));
    expect(files.length).toBeGreaterThan(3); // the walk really followed imports
    const offenders = files.map((f) => [path.relative(APP, f), findSideEffects(readFileSync(f, "utf8"))] as const).filter(([, hits]) => hits.length);
    expect(offenders).toEqual([]);
  });

  it("the guard itself catches each pattern (so a passing run means something)", () => {
    for (const s of ["fetch('/api/x')", "apiRequest('POST', u)", "ws.send(x)", "socket.emit('fire')", "useMutation({})", "localStorage.setItem('k','v')", "new WebSocket(u)", "navigator.sendBeacon(u)"]) expect(findSideEffects(s).length, s).toBeGreaterThan(0);
    expect(findSideEffects("// fetch('/api/x') in a comment\nconst a = 1;")).toEqual([]);
    expect(findSideEffects("localStorage.getItem('frontier:missile-drills')")).toEqual([]); // reading a preference is not a write
  });
});
