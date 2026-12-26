import { describe, expect, it } from "vitest";
import { localInstance } from "./instance";

describe("localInstance", () => {
  it("leaves the normal local game exactly where it was", () => {
    expect(localInstance({})).toMatchObject({
      name: "", port: 5000, pgPort: 5544, algodPort: 4001, kmdPort: 4002, relayPort: 4101, chainHome: "frontier-localnet",
    });
    expect(localInstance({ LOCAL_PORT: "5010" })).toMatchObject({ port: 5010, pgPort: 5544 });
  });

  it("gives every instance its own ports and its own chain", () => {
    const all = ["", "1", "2", "9"].map((n) => localInstance({ LOCAL_INSTANCE: n }));
    const ports = all.flatMap((i) => [i.port, i.pgPort, i.algodPort, i.kmdPort, i.relayPort]);
    expect(new Set(ports).size).toBe(ports.length);
    expect(new Set(all.map((i) => i.chainHome)).size).toBe(all.length);
  });

  it("never stops another instance's chain", () => {
    const all = ["", "1", "2"].map((n) => localInstance({ LOCAL_INSTANCE: n }));
    for (const mine of all) {
      for (const other of all) {
        const running = `/home/me/${other.chainHome}/bin/kmd -d /home/me/${other.chainHome}/net/node/kmd-v0.5 -t 0`;
        expect(new RegExp(mine.kmdPattern).test(running)).toBe(mine === other);
        expect(mine.stopCommand.includes(`~/${other.chainHome}/`)).toBe(mine === other);
      }
    }
  });

  it("refuses a name that could reach into a shell command or another folder", () => {
    for (const bad of ["0", "10", "a", "1;x", "../1", " 1"]) expect(() => localInstance({ LOCAL_INSTANCE: bad })).toThrow("LOCAL_INSTANCE");
  });
});
