/** A small stand-in for Upstash's web address on this computer, for tests only. It can be made to refuse, answer nonsense, never answer, or forget everything. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export type Mood = "well" | "refuses" | "nonsense" | "hangs";
type Reply = { result?: unknown; error?: string };
export class FakeRedis {
  mood: Mood = "well";
  /** Commands received, also the ones never answered. */
  seen: string[][] = [];
  private data = new Map<string, { v: string; until: number }>();
  private server: Server | null = null;
  url = "";
  async start() {
    this.server = createServer((req, res) => {
      let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
        const many = JSON.parse(body || "[]") as unknown[], list = (Array.isArray(many[0]) ? many : [many]) as unknown[][];
        for (const c of list) this.seen.push(c.map(String));
        if (this.mood === "hangs") return;
        if (this.mood === "refuses") { res.writeHead(503).end("down"); return; }
        const answers: Reply[] = list.map((c) => (this.mood === "nonsense" ? { result: this.wrap("{not json") } : { result: this.wrap(this.run(c.map(String))) }));
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(Array.isArray(many[0]) ? answers : answers[0]));
      });
    });
    await new Promise<void>((r) => this.server!.listen(0, "127.0.0.1", r));
    this.url = `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
    return this;
  }
  /** As after a restart without a saved copy. */
  forget() { this.data.clear(); }
  async stop() { this.server?.closeAllConnections(); await new Promise((r) => this.server?.close(r)); }
  // The client asks for base64, and gets it.
  private wrap(v: unknown): unknown { return typeof v === "string" ? Buffer.from(v).toString("base64") : Array.isArray(v) ? v.map((x) => this.wrap(x)) : v; }
  private get(k: string) { const x = this.data.get(k); if (x && x.until < Date.now()) { this.data.delete(k); return null; } return x?.v ?? null; }
  private run([name, ...a]: string[]): unknown {
    switch (name.toLowerCase()) {
      case "set": { const px = a.findIndex((x) => /^px$/i.test(x)), ex = a.findIndex((x) => /^ex$/i.test(x)); this.data.set(a[0], { v: a[1], until: px > 0 ? Date.now() + Number(a[px + 1]) : ex > 0 ? Date.now() + Number(a[ex + 1]) * 1000 : Infinity }); return "OK"; }
      case "get": return this.get(a[0]);
      case "getdel": { const v = this.get(a[0]); this.data.delete(a[0]); return v; }
      case "mget": return a.map((k) => this.get(k));
      case "del": return Number(this.data.delete(a[0]));
      case "decr": { const v = Number(this.get(a[0]) ?? 0) - 1; this.data.set(a[0], { v: String(v), until: this.data.get(a[0])?.until ?? Infinity }); return v; }
      // The only script used: count up and tell the time left.
      case "eval": { const k = a[2], old = this.get(k), v = Number(old ?? 0) + 1, until = old === null ? Date.now() + Number(a[3]) : this.data.get(k)!.until; this.data.set(k, { v: String(v), until }); return [v, until - Date.now()]; }
      default: return 0;
    }
  }
}
