// A briefing is about one owner's view of a plot: it must not survive a change of owner.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PlotTerminalReadout } from "./PlotTerminalReadout";

describe("PlotTerminalReadout", () => {
  it("asks again when the plot changes hands", () => {
    const client = new QueryClient();
    const render = (ownerId: string | null) =>
      renderToStaticMarkup(
        createElement(QueryClientProvider, { client }, createElement(PlotTerminalReadout, { plotId: 7, ownerId })),
      );
    render(null);
    render("player-1");
    expect(client.getQueryCache().getAll()).toHaveLength(2);
  });
});
