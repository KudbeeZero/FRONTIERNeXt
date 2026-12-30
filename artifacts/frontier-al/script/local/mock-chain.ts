/**
 * A stand-in for algod and the indexer, for testing paid purchases without a chain. It holds only the payments
 * it is told about: nothing is signed, sent or real. Listens on 127.0.0.1.
 *
 * Standalone: `node node_modules/tsx/dist/cli.mjs script/local/mock-chain.ts 4999`, then
 * `POST /__control/payment {"txId","sender","receiver","amountMicroAlgo","plotId"}` or `POST /__control/forget {"txId"}`.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import algosdk from "algosdk";

/** `note` replaces the plot-purchase note the game would write. */
export interface MockPayment { txId: string; sender: string; receiver: string; amountMicroAlgo: number; plotId: number; note?: object }

/** algod answers "is it confirmed?" in msgpack and requires a signed transaction in the reply; this one is never sent. */
function pendingReply(confirmedRound: number): Uint8Array {
  const throwaway = algosdk.generateAccount();
  const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
    sender: throwaway.addr, receiver: throwaway.addr, amount: 0,
    suggestedParams: { fee: 0, minFee: 1000, firstValid: 1, lastValid: 1000, genesisHash: new Uint8Array(32).fill(1), genesisID: "mock" },
  });
  return algosdk.encodeMsgpack(new algosdk.modelsv2.PendingTransactionResponse({
    poolError: "", confirmedRound, txn: algosdk.decodeSignedTransaction(txn.signTxn(throwaway.sk)),
  }));
}

export async function startMockChain(port = 0) {
  const payments = new Map<string, MockPayment>();
  const server = createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "POST" && url.pathname.startsWith("/__control/")) {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        if (url.pathname.endsWith("/payment")) payments.set(body.txId, body);
        else payments.delete(body.txId);
        send(200, { ok: true });
      });
      return;
    }
    const pending = url.pathname.match(/^\/v2\/transactions\/pending\/([^/]+)$/);
    if (pending) {
      if (!payments.has(decodeURIComponent(pending[1]))) return send(404, { message: "not found" });
      res.writeHead(200, { "content-type": "application/msgpack" });
      return res.end(Buffer.from(pendingReply(5)));
    }
    const found = url.pathname.match(/^\/v2\/transactions\/([^/]+)$/);
    const p = found ? payments.get(decodeURIComponent(found[1])) : undefined;
    if (!p) return send(404, { message: "not found" });
    send(200, {
      "current-round": 10,
      transaction: {
        id: p.txId, "tx-type": "pay", sender: p.sender, fee: 1000, "first-valid": 1, "last-valid": 1000, "confirmed-round": 5,
        note: Buffer.from(`ASCEND:${JSON.stringify(p.note ?? { game: "FRONTIER", action: "purchase", plotId: p.plotId })}`).toString("base64"),
        "payment-transaction": { amount: p.amountMicroAlgo, receiver: p.receiver, "close-amount": 0 },
      },
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    pay: (p: MockPayment) => void payments.set(p.txId, p),
    forget: (txId: string) => void payments.delete(txId),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

if (process.argv[1]?.endsWith("mock-chain.ts")) {
  startMockChain(Number(process.argv[2] ?? 4999)).then((m) => console.log(`mock chain on ${m.url}`));
}
