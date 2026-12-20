/**
 * client/tests/ui-consistency.spec.tsx
 *
 * Three screen fixes: War Room countdowns follow the server's clock, the admin
 * page is reachable from Help, and the page shows a loading screen before the
 * app starts without losing its "failed to load" safety net.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "fs";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AIActivityFeed, WarRoomPanel } from "@/components/game/WarRoomPanel";
import { HelpContent } from "@/components/game/HelpDialog";
import { setServerTime } from "@/lib/serverClock";
import type { Battle, Player } from "@shared/schema";

/** A device clock that runs ten minutes behind the server. */
function serverTenMinutesAhead(): number {
  const now = Date.now();
  setServerTime(now + 600_000, now);
  return now + 600_000;
}

afterEach(() => setServerTime(0, 0));

describe("War Room timers", () => {
  it("counts a battle down against the server clock", () => {
    const server = serverTenMinutesAhead();
    const battle = {
      id: "battle-1", status: "pending", attackerId: "a", targetParcelId: "parcel-1",
      startTs: server - 30_000, resolveTs: server + 90_500, attackerPower: 1, defenderPower: 1,
    } as unknown as Battle;

    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <WarRoomPanel battles={[battle]} events={[]} players={[]} />
      </QueryClientProvider>,
    );

    expect(html).toContain(">1m 30s<");
  });

  it("counts an AI faction's attack lock against the server clock", () => {
    const server = serverTenMinutesAhead();
    const ai = {
      id: "ai-1", name: "KRONOS", isAI: true, ownedParcels: [], attackCooldownUntil: server + 29_500,
    } as unknown as Player;

    const html = renderToStaticMarkup(<AIActivityFeed players={[ai]} events={[]} />);

    expect(html).toContain("Attack locked 30s");
  });
});

describe("admin page", () => {
  it("is linked from the Help popup", () => {
    expect(renderToStaticMarkup(<HelpContent />)).toContain('href="/admin"');
  });
});

describe("page loading screen", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");

  /** Run the page's safety-net script and report whether it raised its overlay. */
  function safetyNetFires(stillLoading: boolean): boolean {
    const script = page.split("<script>")[1].split("</script>")[0];
    let check = () => {};
    let overlay = false;
    const element = () => ({ setAttribute() {}, appendChild() {} });
    new Function("window", "document", script)(
      { addEventListener() {}, setTimeout: (fn: () => void) => { check = fn; } },
      {
        getElementById: (id: string) =>
          id === "root" ? { firstChild: element() } : id === "boot-loading" && stillLoading ? element() : null,
        createElement: element,
        documentElement: { appendChild: () => { overlay = true; } },
      },
    );
    check();
    return overlay;
  }

  it("is inside #root, where the app replaces it", () => {
    expect(page).toMatch(/<div id="root">\s*<div id="boot-loading"/);
  });

  it("still reports a failed load when the loading screen never goes away", () => {
    expect(safetyNetFires(true)).toBe(true);
  });

  it("stays quiet once the app has replaced the loading screen", () => {
    expect(safetyNetFires(false)).toBe(false);
  });
});
