/**
 * server/wsServer.ts
 *
 * FRONTIER WebSocket broadcast server.
 *
 * Dirty-flag + debounce design:
 *   - Any part of the server calls markDirty() when game state changes.
 *   - A flush loop runs every FLUSH_INTERVAL_MS. If dirty, it refreshes the
 *     state feed once and sends each client only what changed for them.
 *   - Player action handlers call markDirty() instead of the old pattern
 *     of getGameState() + broadcastGameState() inline.
 *   - Result: no matter how many actions fire in one flush window, exactly
 *     one DB read and one broadcast round occurs per interval.
 *
 * Message envelope format:
 *   { type: "sync_hello", epoch, version }   — on connect and after a reset
 *   { type: "game_state_delta", delta }      — see shared/stateSync.ts
 *   { type: "ping" }
 *
 * Clients MUST respond to "ping" with "pong" within 30 seconds or they
 * are terminated.
 */

import { WebSocketServer, WebSocket } from "ws";
import { attachSocketPath } from "./wsUpgrade";
import type { Server, IncomingMessage } from "http";
import type { StateFeed } from "./stateFeed";
import { getPoolStats } from "./db";
import { isDbHalted } from "./dbHaltMiddleware";
import { tokenIssuedAt, verifySession, isWalletAuthRequired, SESSION_COOKIE } from "./auth";

const FLUSH_INTERVAL_MS = 1_500;

/** A connected socket: who it is (null = anon) and what it has been sent. */
type WsClient = WebSocket & { playerId?: string | null; sent?: { epoch: string; version: number } };

// ── Connection limits (DoS hardening) ────────────────────────────────────────
// Inbound frames are only small ping/pong JSON, so cap payload size well above
// that. Connection caps default to a generous per-IP limit (tune/disable via
// env: 0 = unlimited) so they protect against connection-spam without wrongly
// blocking legitimately NAT'd users.
const WS_MAX_PAYLOAD_BYTES = 64 * 1024;
// Guard against a non-numeric env value silently disabling the cap (NaN). 0 = disabled.
const _perIpRaw = Number(process.env.WS_MAX_CONN_PER_IP);
const WS_MAX_CONN_PER_IP = Number.isFinite(_perIpRaw) ? _perIpRaw : 25;
const _globalRaw = Number(process.env.WS_MAX_CONN);
const WS_MAX_CONN = Number.isFinite(_globalRaw) ? _globalRaw : 0;
// Per-IP connection counter is intentionally per-instance (NOT Redis-backed): a
// distributed counter would leak on crash/ungraceful disconnect and wrongly
// block real users. Per-instance caps already bound connection spam on each node.
const _connByIp = new Map<string, number>();

/** Real client IP, honouring the trust-proxy X-Forwarded-For first hop. */
function clientIpFromReq(req: IncomingMessage): string {
  const fwd = req.headers["x-forwarded-for"];
  const first = Array.isArray(fwd) ? fwd[0] : (fwd ?? "").split(",")[0];
  return (first || req.socket.remoteAddress || "unknown").trim();
}

/**
 * Extract the session token from the upgrade request. Browsers cannot set
 * custom headers on a WebSocket, so the token arrives via the `?token=` query
 * param (primary) or the session cookie (same-/cross-site with SameSite=None).
 */
function tokenFromReq(req: IncomingMessage): string | null {
  try {
    const url = new URL(req.url ?? "", "http://localhost");
    const q = url.searchParams.get("token");
    if (q) return q;
  } catch { /* malformed url */ }
  const cookie = req.headers.cookie;
  if (cookie) {
    for (const part of cookie.split(";")) {
      const i = part.indexOf("=");
      if (i < 0) continue;
      if (part.slice(0, i).trim() === SESSION_COOKIE) {
        return decodeURIComponent(part.slice(i + 1).trim());
      }
    }
  }
  return null;
}

// ── Diagnostic counters ──────────────────────────────────────────────────────
let _flushCount = 0;
let _flushErrorCount = 0;
let _totalFlushTimeMs = 0;
let _maxFlushTimeMs = 0;
let _maxPayloadSize = 0;

let _wss: WebSocketServer | null = null;
let _feed: StateFeed | null = null;
let _dirty = false;
let _flushTimer: ReturnType<typeof setInterval> | null = null;

let _sessionCheck: ((playerId: string, issuedAt: number) => Promise<boolean>) | null = null;
/** Asks, besides a valid signature, whether the account is still welcome (private alpha). */
export function useSessionCheck(check: (playerId: string, issuedAt: number) => Promise<boolean>): void { _sessionCheck = check; }
/** Ends a player's live connections, for example when their account is switched off. */
export function closePlayerSockets(playerId: string): void {
  _wss?.clients.forEach((ws) => { if ((ws as WsClient).playerId === playerId) ws.close(1008, "session ended"); });
}

/** The routes own the state feed; writes and broadcasts go through it. */
export function useStateFeed(feed: StateFeed): void {
  _feed = feed;
}

export function initWsServer(httpServer: Server): WebSocketServer {
  // noServer + explicit routing: answer only /ws and leave /vite-hmr (dev hot reload) alone.
  _wss = attachSocketPath(httpServer, new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD_BYTES }), "/ws");

  _wss.on("connection", (ws, req: IncomingMessage) => {
    const ip = clientIpFromReq(req);

    // ── Authentication ───────────────────────────────────────────────────────
    // Tie the realtime feed to a verified wallet session. The per-connection
    // playerId also drives broadcast scoping (below) so each client only ever
    // receives their own economic data.
    const auth = verifySession(tokenFromReq(req));
    if (isWalletAuthRequired() && !auth) {
      ws.close(1008, "authentication required");
      return;
    }
    if (_sessionCheck) {
      if (!auth) return ws.close(1008, "authentication required");
      // Until the answer is there the connection counts as nobody's, so it receives nothing personal; a refusal closes it.
      _sessionCheck(auth.playerId, tokenIssuedAt(tokenFromReq(req)))
        .then((ok) => { if (ok) (ws as WsClient).playerId = auth.playerId; else ws.close(1008, "authentication required"); }, () => ws.close(1013, "try again"));
    }
    (ws as WsClient).playerId = _sessionCheck ? null : auth?.playerId ?? null;

    // Enforce connection caps before doing any work (0 = disabled).
    if (WS_MAX_CONN > 0 && _wss!.clients.size > WS_MAX_CONN) {
      ws.close(1013, "server connection limit reached");
      return;
    }
    const ipCount = _connByIp.get(ip) ?? 0;
    if (WS_MAX_CONN_PER_IP > 0 && ipCount >= WS_MAX_CONN_PER_IP) {
      ws.close(1013, "too many connections");
      return;
    }
    _connByIp.set(ip, ipCount + 1);

    let alive = true;
    console.log(`[ws] Client connected (total: ${_wss!.clients.size})`);

    // Immediately seed the client's server-clock so countdowns are drift-free
    // from the first render (re-sent periodically below).
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "time_sync", serverTime: Date.now() }));
    }

    ws.on("message", (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === "pong") alive = true;
      } catch { /* ignore malformed */ }
    });

    ws.on("error", () => ws.terminate());

    // Ping every 25 s to keep reverse-proxy connections alive
    const pingInterval = setInterval(() => {
      if (!alive) { clearInterval(pingInterval); ws.terminate(); return; }
      alive = false;
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "ping" }));
        // Re-sync the server clock periodically to correct long-session drift.
        ws.send(JSON.stringify({ type: "time_sync", serverTime: Date.now() }));
      }
    }, 25_000);

    ws.on("close", () => {
      clearInterval(pingInterval);
      const remaining = (_connByIp.get(ip) ?? 1) - 1;
      if (remaining <= 0) _connByIp.delete(ip);
      else _connByIp.set(ip, remaining);
      console.log(`[ws] Client disconnected (total: ${_wss!.clients.size})`);
    });

    // The client already fetched a snapshot: tell it where the server is now,
    // so it can ask for whatever it missed. Deltas follow from this point.
    const feed = _feed;
    feed?.refresh().then(() => hello(ws as WsClient, feed)).catch((err) => {
      console.warn("[ws] hello failed:", err instanceof Error ? err.message : err);
    });
  });

  // Flush loop — one DB read + broadcast per interval when dirty
  _flushTimer = setInterval(async () => {
    if (!_dirty || !_feed || !_wss) return;
    if (isDbHalted()) return;
    if (_wss.clients.size === 0) { _dirty = false; return; }
    _dirty = false;
    _flushCount++;

    const flushStart = Date.now();
    const clientCount = _wss.clients.size;

    try {
      await _feed.refresh();
      // Per-connection scoped broadcast (fog of war / EPI protection).
      const payloadSize = _broadcastChanges(_feed);

      // Track payload size metrics
      if (payloadSize > _maxPayloadSize) {
        _maxPayloadSize = payloadSize;
      }

      // Log large payloads (>500KB) as potential performance issues
      if (payloadSize > 500_000) {
        console.warn(`[ws] Large broadcast payload: ${(payloadSize / 1024).toFixed(1)} KB to ${clientCount} clients`);
      }

      const flushDuration = Date.now() - flushStart;
      _totalFlushTimeMs += flushDuration;
      if (flushDuration > _maxFlushTimeMs) {
        _maxFlushTimeMs = flushDuration;
      }

      // Log slow flushes (>500ms)
      if (flushDuration > 500) {
        console.warn(`[ws] Slow flush #${_flushCount}: ${flushDuration}ms (payload: ${(payloadSize / 1024).toFixed(1)} KB, clients: ${clientCount})`);
      }

      // Periodic stats dump every 100 flushes (~2.5 minutes)
      if (_flushCount % 100 === 0) {
        const avgFlushTime = _totalFlushTimeMs / _flushCount;
        console.log(`[ws] Stats: flushes=${_flushCount}, errors=${_flushErrorCount}, avg=${avgFlushTime.toFixed(0)}ms, max=${_maxFlushTimeMs}ms, maxPayload=${(_maxPayloadSize / 1024).toFixed(1)}KB`);
      }
    } catch (err) {
      _flushErrorCount++;
      const flushDuration = Date.now() - flushStart;
      console.error(`[ws] Flush #${_flushCount} FAILED after ${flushDuration}ms:`, err instanceof Error ? err.message : err);
      _dirty = true;
    }
  }, FLUSH_INTERVAL_MS);

  // ── Chain health broadcast — every 60 s ─────────────────────────────────────
  // Probes the Algorand node and DB pool, then pushes a compact `chain_health`
  // message to all connected clients for the in-game HUD indicator.
  const _broadcastChainHealth = async () => {
    if (!_wss || _wss.clients.size === 0) return;
    try {
      // Lazy import to avoid circular deps and to tolerate missing chain config
      const { getAlgodClient } = await import("./services/chain/client");
      const algod = getAlgodClient();
      const probeStart = Date.now();
      let algorand: Record<string, unknown>;
      try {
        const status = await Promise.race([
          algod.status().do(),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 4_000)),
        ]) as Record<string, unknown>;
        algorand = {
          connected: true,
          network: process.env.ALGORAND_NETWORK ?? "testnet",
          latencyMs: Date.now() - probeStart,
          lastRound: typeof status["last-round"] === "bigint" ? Number(status["last-round"]) : (status["last-round"] ?? null),
        };
      } catch {
        algorand = {
          connected: false,
          network: process.env.ALGORAND_NETWORK ?? "testnet",
          error: "unreachable",
        };
      }
      const pool = getPoolStats();
      _broadcastRaw({
        type: "chain_health",
        payload: {
          ok: (algorand.connected as boolean) && pool.errorCount === 0,
          timestamp: new Date().toISOString(),
          uptimeSeconds: Math.floor(process.uptime()),
          algorand,
          db: {
            connected: true,
            errorCount: pool.errorCount,
            totalCount: pool.totalCount,
          },
        },
      });
    } catch (err) {
      console.warn("[ws] chain_health probe failed:", err instanceof Error ? err.message : err);
    }
  };

  // Fire once 10 s after startup so the HUD has data quickly, then every 60 s
  setTimeout(_broadcastChainHealth, 10_000);
  setInterval(_broadcastChainHealth, 60_000);

  console.log(`[ws] WebSocket server attached to /ws (flush every ${FLUSH_INTERVAL_MS}ms)`);
  return _wss;
}

/** Mark game state as changed. Next flush tick will broadcast. */
export function markDirty(): void {
  _feed?.markStale();
  _dirty = true;
}

/** Send a pre-serialized object to all open clients. Internal use only. */
function _broadcastRaw(obj: unknown): void {
  if (!_wss) return;
  const msg = JSON.stringify(obj);
  for (const client of _wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

function hello(client: WsClient, feed: StateFeed): void {
  if (client.readyState !== WebSocket.OPEN) return;
  client.sent = feed.head;
  client.send(JSON.stringify({ type: "sync_hello", ...feed.head }));
}

/** Send each client what changed for them. Returns the largest message size. */
function _broadcastChanges(feed: StateFeed): number {
  if (!_wss) return 0;
  const { epoch, version } = feed.head;
  let largest = 0;
  for (const client of _wss.clients as Set<WsClient>) {
    if (client.readyState !== WebSocket.OPEN || !client.sent) continue;
    if (client.sent.epoch !== epoch) { hello(client, feed); continue; }
    if (client.sent.version >= version) continue;
    const viewer = client.playerId ?? null;
    const delta = feed.delta({ ...client.sent, viewer }, viewer);
    if (!delta) { hello(client, feed); continue; }
    client.sent = { epoch, version };
    const message = JSON.stringify({ type: "game_state_delta", delta });
    largest = Math.max(largest, message.length);
    client.send(message);
  }
  return largest;
}

/**
 * broadcastRaw — send any custom message envelope to all connected clients.
 * Use for non-game-state events such as TRADE_FILLED notifications.
 */
export function broadcastRaw(obj: unknown): void {
  _broadcastRaw(obj);
}

/** Number of currently-connected WS clients (0 if the server isn't up yet). */
export function wsClientCount(): number {
  return _wss?.clients.size ?? 0;
}

/**
 * broadcastWorldEvent — send a single world event to all connected clients
 * immediately (not waiting for the flush tick). Used by appendWorldEvent()
 * to stream real-time activity to the client Activity Feed overlay.
 * Message format: { type: "world_event", payload: WorldEvent }
 */
export function broadcastWorldEvent(event: unknown): void {
  _broadcastRaw({ type: "world_event", payload: event });
}

/**
 * sendToPlayers — deliver a message only to sockets authenticated as one of the given players.
 * Unlike broadcastRaw this never reaches other players, so it is the channel for private notices.
 * A player who is offline simply gets nothing here; the durable record is how they catch up.
 */
export function sendToPlayers(playerIds: readonly string[], obj: unknown): number {
  if (!_wss) return 0;
  const want = new Set(playerIds);
  const msg = JSON.stringify(obj);
  let sent = 0;
  for (const client of _wss.clients as Set<WsClient>) {
    if (client.readyState === WebSocket.OPEN && client.playerId && want.has(client.playerId)) {
      client.send(msg);
      sent += 1;
    }
  }
  return sent;
}
