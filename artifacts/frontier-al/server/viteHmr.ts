/**
 * Where the browser's dev hot-reload socket connects. With no override it uses the page's own
 * host and port, which is right for every local run. A hosted proxy (Replit, see
 * .replit-artifact/artifact.toml) sets VITE_HMR_CLIENT_PORT / VITE_HMR_PROTOCOL explicitly.
 * Forcing wss:443 by default made every local page load throw "WebSocket closed without opened".
 */
export function hmrClientOptions(env: Record<string, string | undefined>): { clientPort?: number; protocol?: "ws" | "wss" } {
  const out: { clientPort?: number; protocol?: "ws" | "wss" } = {};
  const port = Number.parseInt(env.VITE_HMR_CLIENT_PORT ?? "", 10);
  if (Number.isInteger(port) && port > 0) out.clientPort = port;
  if (env.VITE_HMR_PROTOCOL === "ws" || env.VITE_HMR_PROTOCOL === "wss") out.protocol = env.VITE_HMR_PROTOCOL;
  return out;
}
