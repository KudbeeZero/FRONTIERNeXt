// A signed session for a player who no longer exists is not a session: the game must sign in again.
import { describe, expect, it } from "vitest";
import { sessionAnswer } from "./sessionAnswer";

const auth = { address: "ADDR", playerId: "p1" };
describe("sessionAnswer", () => {
  it("answers 401 without a session, and when its player is gone", async () => {
    expect((await sessionAnswer(null, async () => undefined)).status).toBe(401);
    expect(await sessionAnswer(auth, async () => undefined)).toMatchObject({ status: 401, clear: true });
  });
  it("answers with the player when there is one", async () => {
    expect(await sessionAnswer(auth, async () => ({ id: "p1" }))).toMatchObject({ status: 200, body: { authenticated: true, address: "ADDR", player: { id: "p1" } } });
  });
  it("never signs anyone out because the database could not be read", async () => {
    expect((await sessionAnswer(auth, async () => { throw new Error("down"); })).status).toBe(503);
  });
});
