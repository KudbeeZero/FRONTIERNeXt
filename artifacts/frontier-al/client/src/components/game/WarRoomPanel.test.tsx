import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WarRoomPanel } from "./WarRoomPanel";

describe("the War Room's way into the Battlefront", () => {
  it("offers an Open Battlefront link on desktop widths only", () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <WarRoomPanel battles={[]} events={[]} players={[]} />
      </QueryClientProvider>,
    );
    const link = html.match(/<a [^>]*data-testid="warroom-open-battlefront"[^>]*>/)?.[0] ?? "";
    expect(link).toContain('href="/battle-planner"');
    // Hidden below 1024 px, where the Battlefront is the old column.
    expect(link).toMatch(/class="hidden [^"]*lg:flex/);
    expect(html).toContain("Open Battlefront");
  });
});
