import type { Server } from "node:http";
import type { WebSocketServer } from "ws";

/**
 * Route only `path` upgrades to `wss` (created with { noServer: true }) and leave every
 * other upgrade (the dev hot-reload socket at /vite-hmr) to its own listener.
 * `new WebSocketServer({ server, path })` instead answers 400 to every other path.
 */
export function attachSocketPath(httpServer: Server, wss: WebSocketServer, path: string): WebSocketServer {
  httpServer.on("upgrade", (req, socket, head) => {
    const pathname = (req.url ?? "").split("?")[0];
    if (pathname !== path) return;
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });
  return wss;
}
