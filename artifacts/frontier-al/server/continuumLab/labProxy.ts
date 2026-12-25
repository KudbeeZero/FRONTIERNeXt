import type { IncomingMessage } from "node:http";
import { isLocalRequest } from "../config/environment";

/**
 * Vite `bypass` for the lab's proxy entry; false means 404. The dev server listens on every interface and the proxy
 * connects from this machine with a rewritten Host, so the lab's own check cannot see who really asked.
 */
export function labProxyBypass(req: IncomingMessage): false | undefined {
  return isLocalRequest({ remoteAddress: req.socket.remoteAddress, host: req.headers.host, origin: req.headers.origin }) ? undefined : false;
}
