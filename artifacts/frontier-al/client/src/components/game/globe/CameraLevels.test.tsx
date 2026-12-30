import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CameraLevels } from "./CameraLevels";

const settlement = (currentPlayerId: string | null, ownerId: string | null) => {
  const html = renderToStaticMarkup(createElement(CameraLevels, { bases: [], currentPlayerId, selected: { id: "p1", lat: 10, lng: 20, ownerId } }));
  return html.match(/<button[^>]*camera-settlement[^>]*>/)![0];
};

describe("camera distance buttons", () => {
  it("goes down to the player's own land before its first building stands", () => {
    expect(settlement("me", "me")).not.toContain("disabled=");
  });
  it("finds the player's land when nothing is selected", () => {
    const html = renderToStaticMarkup(createElement(CameraLevels, { bases: [], currentPlayerId: "me", selected: undefined, land: { lat: 1, lng: 2 } }));
    expect(html).not.toContain("disabled=");
  });
  it("stays off, and says why, over land that is not the player's", () => {
    for (const tag of [settlement("me", "other"), settlement("me", null), settlement(null, null)]) {
      expect(tag).toContain("disabled=");
      expect(tag).toContain("Claim a territory first");
    }
  });
});
