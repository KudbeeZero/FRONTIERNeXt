import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ORDER, clock, nextOf } from "./album";
const read = (f: string) => JSON.parse(readFileSync(new URL(`../../../public/audio/${f}`, import.meta.url), "utf8"));
it("lists every piece of the story once, and all of them exist with an outline", () => {
  const music = (read("audio-manifest.json").entries as { id: string; kind: string }[]).filter((e) => e.kind === "music").map((e) => e.id), shapes = read("audio-shapes.json");
  expect(new Set(ORDER).size).toBe(ORDER.length);
  expect([...ORDER].sort()).toEqual(music.filter((id) => !id.startsWith("oath-")).sort());
  for (const id of music) { expect(shapes[id].length, id).toBe(140); expect(Math.max(...shapes[id]), id).toBe(99); }
});
it("goes to the next piece and stops after the last", () => { expect(nextOf(ORDER[0], 1)).toBe(ORDER[1]); expect(nextOf(ORDER.at(-1)!, 1)).toBeNull(); expect(nextOf(ORDER[0], -1)).toBeNull(); expect(clock(65)).toBe("1:05"); });
