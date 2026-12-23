import { describe, it, expect, afterEach } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import { attachSocketPath } from "./wsUpgrade";

// The game socket (/ws) shares the HTTP server with the dev hot-reload socket (/vite-hmr).
// It must answer only its own path and leave every other upgrade to its owner.
const open = (url: string) => new Promise<string>((resolve) => {
  const ws = new WebSocket(url);
  ws.on("open", () => { ws.close(); resolve("open"); });
  ws.on("unexpected-response", (_req, res) => resolve(`http ${res.statusCode}`));
  ws.on("error", (e) => resolve(`error ${e.message}`));
});

let server: Server; const sockets: WebSocketServer[] = [];
afterEach(async () => { sockets.splice(0).forEach((s) => s.close()); await new Promise((r) => server.close(r)); });

async function serve(setupGame: (s: Server) => WebSocketServer): Promise<number> {
  server = createServer();
  sockets.push(setupGame(server));
  const hmr = new WebSocketServer({ noServer: true }); sockets.push(hmr);
  server.on("upgrade", (req, socket, head) => {
    if (req.url?.startsWith("/vite-hmr")) hmr.handleUpgrade(req, socket, head, (ws) => hmr.emit("connection", ws, req));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return (server.address() as AddressInfo).port;
}

describe("websocket upgrade routing", () => {
  it("root cause: ws attached with { server, path } answers 400 to every other path", async () => {
    const port = await serve((s) => new WebSocketServer({ server: s, path: "/ws" }));
    expect(await open(`ws://127.0.0.1:${port}/vite-hmr`)).toBe("http 400");
  });

  it("attachSocketPath serves /ws and leaves /vite-hmr to its owner", async () => {
    const port = await serve((s) => attachSocketPath(s, new WebSocketServer({ noServer: true }), "/ws"));
    expect(await open(`ws://127.0.0.1:${port}/ws`)).toBe("open");
    expect(await open(`ws://127.0.0.1:${port}/ws?token=abc`)).toBe("open");
    expect(await open(`ws://127.0.0.1:${port}/vite-hmr?token=x`)).toBe("open");
  });
});
