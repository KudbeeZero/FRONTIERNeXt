import { describe, it, expect } from "vitest";
import net from "node:net";
import { privateIPv4s, startRelay } from "./relay";

const listen = (server: net.Server) =>
  new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as net.AddressInfo).port)));

describe("the loopback relay to the chain inside WSL", () => {
  it("only ever forwards to a private address", () => {
    expect(privateIPv4s("172.23.147.21 172.17.0.1 8.8.8.8 fd00::1 100.64.0.1\n")).toEqual(["172.23.147.21", "172.17.0.1"]);
    expect(privateIPv4s("")).toEqual([]);
  });

  it("forwards both ways and is reachable from this machine only", async () => {
    const node = net.createServer((s) => s.on("data", (d) => s.end(`node got ${d}`)));
    const port = await listen(node);
    const relay = await startRelay({ listenPort: 0, host: "127.0.0.1", port });
    expect(relay.address).toBe("127.0.0.1");

    const reply = await new Promise<string>((resolve, reject) => {
      const client = net.connect(relay.port, "127.0.0.1", () => client.write("ping"));
      let seen = "";
      client.on("data", (d) => (seen += d)).on("end", () => resolve(seen)).on("error", reject);
    });
    expect(reply).toBe("node got ping");

    await relay.stop();
    node.close();
  });

  it("drops the caller when the node is gone instead of crashing", async () => {
    const gone = net.createServer();
    const port = await listen(gone);
    await new Promise((resolve) => gone.close(resolve));
    const relay = await startRelay({ listenPort: 0, host: "127.0.0.1", port });
    await new Promise<void>((resolve) => {
      const client = net.connect(relay.port, "127.0.0.1");
      client.on("error", () => undefined).on("close", () => resolve());
    });
    await relay.stop();
  });
});
