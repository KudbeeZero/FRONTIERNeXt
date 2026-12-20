/**
 * On Windows the local chain runs inside WSL, and WSL's own localhost forwarding
 * is not dependable. This relay listens on 127.0.0.1 only and forwards to the
 * node, so the game, the browser and the safety guard only ever see loopback.
 */
import net from "node:net";

const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)\d{1,3}\.\d{1,3}(\.\d{1,3})?$/;

/** The private IPv4 addresses in the output of `hostname -I`. */
export function privateIPv4s(output: string): string[] {
  return output.split(/\s+/).filter((a) => net.isIPv4(a) && PRIVATE_IPV4.test(a));
}

export interface Relay {
  address: string;
  port: number;
  stop(): Promise<void>;
}

export async function startRelay(options: { listenPort: number; host: string; port: number }): Promise<Relay> {
  const open = new Set<net.Socket>();
  const server = net.createServer((caller) => {
    const node = net.connect(options.port, options.host);
    for (const [socket, other] of [[caller, node], [node, caller]] as const) {
      open.add(socket);
      socket.on("error", () => other.destroy());
      socket.on("close", () => { open.delete(socket); other.destroy(); });
    }
    caller.pipe(node).pipe(caller);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.listenPort, "127.0.0.1", resolve);
  });
  const bound = server.address() as net.AddressInfo;
  return {
    address: bound.address,
    port: bound.port,
    stop: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      for (const socket of Array.from(open)) socket.destroy();
    }),
  };
}
