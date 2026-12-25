/**
 * Guard for gameplay-audit finding F3 (2026-12-25): these player-facing places named the network as a
 * literal "Algorand TestNet" whatever ALGORAND_NETWORK was. They must use shared/networkName.ts.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const APP = path.resolve(__dirname, "../..");
const FILES = ["server/routes.ts", "client/src/hooks/useBlockchainActions.ts"];

describe("no hardcoded network label", () => {
  for (const rel of FILES) {
    it(`${rel} does not hardcode "Algorand TestNet"`, () => {
      expect(readFileSync(path.join(APP, rel), "utf8")).not.toMatch(/Algorand TestNet/);
    });
  }
});
