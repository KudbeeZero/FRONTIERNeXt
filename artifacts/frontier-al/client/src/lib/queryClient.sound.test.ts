import { beforeEach, expect, it, vi } from "vitest";
const cue = vi.hoisted(() => vi.fn());
vi.mock("@/audio/director", async (real) => ({ ...(await real<object>()), cue }));
import { queryClient } from "./queryClient";

const answer = (data: unknown) => queryClient.getMutationCache().build(queryClient, { meta: { sound: "confirmed" }, mutationFn: async () => data }).execute(undefined);
beforeEach(() => cue.mockClear());

it("confirms by sound only what the server confirmed", async () => {
  await answer({ success: false, reason: "wallet_not_opted_in" }); expect(cue.mock.calls).toEqual([["rejected"]]);
  cue.mockClear(); await answer({ success: true }); expect(cue.mock.calls[0][0]).toBe("confirmed");
  cue.mockClear(); await answer({ collected: { iron: 1 } }); expect(cue.mock.calls[0][0]).toBe("confirmed");
});
