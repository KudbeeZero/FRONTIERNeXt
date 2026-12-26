/**
 * Tells the observer what the game committed: PostgreSQL itself reports each change to a base, or to the plot terms it
 * depends on. The reports leave the database only when the game's transaction commits, in commit order; a rolled-back
 * transaction reports nothing.
 *
 * The feed uses a connection of its own. It creates three reporting triggers whose functions live in that connection's temporary
 * schema, so PostgreSQL removes them when the connection ends, and then makes itself read-only. The triggers read rows and
 * send a message; an error inside them is swallowed there, so it cannot fail the game's transaction.
 */
import { Client } from "pg";
import type { ObservedBase, ObservedPlot, ObserveHealth } from "@shared/continuumObserve";

export interface CommittedChange {
  transaction: string;
  parcelId: string;
  atUs: string;
  atSource: "commit" | "statement";
  base: { before: ObservedBase | null; after: ObservedBase | null };
  plot: { before: ObservedPlot; after: ObservedPlot };
  /** When this process had it, wall clock. */
  receivedAt: number;
}
export interface FeedHandlers {
  /** Everything there is, after which only changes follow. `why` is set when changes may have been missed before it. */
  snapshot(rows: { base: ObservedBase; plot: ObservedPlot }[], why: string | null): void;
  change(c: CommittedChange): void;
}
export interface CommitFeed {
  start(handlers: FeedHandlers): void;
  /** Reads everything again, as after a lost connection. */
  resync(why: string | null): void;
  status(): ObserveHealth["feed"];
  stop(): Promise<void>;
}

const PLOT = (r: string) => `json_build_object('id', ${r}.id, 'plotId', ${r}.plot_id, 'biome', ${r}.biome, 'richness', ${r}.richness, 'yieldMultiplier', ${r}.yield_multiplier, 'ownerId', ${r}.owner_id)`;
const BASE = (r: string) => `json_build_object('ownerId', ${r}.owner_id, 'buildings', ${r}.buildings, 'construction', ${r}.construction, 'stock', ${r}.stock, 'accruedAt', ${r}.accrued_at, 'rewardProgress', ${r}.reward_progress)`;
const SEND = `
  PERFORM pg_notify(TG_ARGV[0], json_build_object('x', pg_current_xact_id()::text, 'at', floor(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, 'id', pid, 'b', b, 'a', a, 'pb', pb, 'pa', pa)::text);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  BEGIN PERFORM pg_notify(TG_ARGV[0], json_build_object('x', pg_current_xact_id()::text, 'id', pid, 'lost', SQLERRM)::text); EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN NULL;
END $f$`;
const DECLARE = "RETURNS trigger LANGUAGE plpgsql AS $f$ DECLARE pid text; b json; a json; pb json; pa json; BEGIN";
const INSTALL = (name: string) => [
  `CREATE FUNCTION pg_temp.continuum_base() ${DECLARE}
  IF TG_OP <> 'INSERT' THEN pid := OLD.parcel_id; b := ${BASE("OLD")}; END IF;
  IF TG_OP <> 'DELETE' THEN pid := NEW.parcel_id; a := ${BASE("NEW")}; END IF;
  SELECT ${PLOT("p")} INTO pa FROM public.parcels p WHERE p.id = pid;
  IF pa IS NULL THEN RETURN NULL; END IF;
  pb := pa; ${SEND}`,
  `CREATE FUNCTION pg_temp.continuum_plot() ${DECLARE}
  pid := NEW.id;
  SELECT ${BASE("t")} INTO a FROM public.territory_bases t WHERE t.parcel_id = pid;
  IF a IS NULL THEN RETURN NULL; END IF;
  b := a; pb := ${PLOT("OLD")}; pa := ${PLOT("NEW")}; ${SEND}`,
  `CREATE FUNCTION pg_temp.continuum_emptied() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN PERFORM pg_notify(TG_ARGV[0], json_build_object('x', pg_current_xact_id()::text, 'emptied', true)::text); RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN NULL; END $f$`,
  `CREATE TRIGGER ${name}_all AFTER TRUNCATE ON public.territory_bases FOR EACH STATEMENT EXECUTE FUNCTION pg_temp.continuum_emptied('${name}')`,
  `CREATE TRIGGER ${name} AFTER INSERT OR UPDATE OR DELETE ON public.territory_bases FOR EACH ROW EXECUTE FUNCTION pg_temp.continuum_base('${name}')`,
  `CREATE TRIGGER ${name} AFTER UPDATE ON public.parcels FOR EACH ROW WHEN ((OLD.biome, OLD.richness, OLD.yield_multiplier, OLD.owner_id) IS DISTINCT FROM (NEW.biome, NEW.richness, NEW.yield_multiplier, NEW.owner_id)) EXECUTE FUNCTION pg_temp.continuum_plot('${name}')`,
];
/** Left behind only if the database itself was killed while watched: their connection is gone but its clean-up never ran. */
const STALE = `SELECT tgname, tgrelid::regclass::text AS tab FROM pg_trigger WHERE tgname ~ '^continuum_observe_[0-9]+(_all)?$' AND NOT EXISTS (SELECT 1 FROM pg_stat_activity WHERE pid = substring(tgname FROM '[0-9]+')::int)`;
const RETRY_MS = [250, 1_000, 2_000, 5_000];

/** `xmin:xmax:running,...`: was transaction `x` finished when the snapshot was taken? */
export function inSnapshot(x: string, snapshot: string): boolean {
  const [low, high, running] = snapshot.split(":"), n = BigInt(x);
  return n < BigInt(low) || (n < BigInt(high) && !running.split(",").includes(x));
}

type Message = { x: string; at: string; id: string; b: ObservedBase | null; a: ObservedBase | null; pb: ObservedPlot; pa: ObservedPlot; lost?: string; emptied?: boolean };

export function createCommitFeed(databaseUrl: string): CommitFeed {
  const state: ObserveHealth["feed"] = { state: "connecting", reason: null, commitTimes: false, reconnects: 0, clockSkewMs: null, queries: 0 };
  let handlers: FeedHandlers, client: Client | null = null, name = "", stopped = false, tries = 0, retry: NodeJS.Timeout | undefined;
  let held: Message[] = [], snapshot = "", busy: Promise<void> = Promise.resolve(), scheduled = false, again: { why: string | null } | null = null;

  const ask = (c: Client, text: string, values?: unknown[]) => { state.queries++; return c.query(text, values); };
  const lost = (c: Client | null, why: string) => {
    if (stopped || c !== client) return;
    client = null; held = [];
    c?.end().catch(() => undefined);
    Object.assign(state, { state: "lost", reason: why });
    retry = setTimeout(() => void connect(`the connection that reports commits was lost (${why})`), RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
    retry.unref();
  };

  async function readAll(c: Client, why: string | null) {
    await ask(c, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const seen = (await ask(c, "SELECT pg_current_snapshot()::text s")).rows[0].s as string;
    const { rows } = await ask(c, `SELECT ${BASE("t")} AS base, ${PLOT("p")} AS plot FROM public.territory_bases t JOIN public.parcels p ON p.id = t.parcel_id AND p.owner_id = t.owner_id`);
    await ask(c, "COMMIT");
    snapshot = seen;
    handlers.snapshot(rows, why);
  }

  /**
   * PostgreSQL delivers all reports of a transaction in one go and answers queries after them. So once this query, sent after
   * the first report, is answered, every report of that transaction is here.
   */
  async function deliver(c: Client) {
    while (held.length && c === client) {
      const known = new Set(held.map((m) => m.x)), sent = Date.now();
      const { rows } = await ask(c, `SELECT x, ${state.commitTimes ? "floor(extract(epoch FROM pg_xact_commit_timestamp(x::xid8::xid)) * 1000000)::bigint::text" : "NULL"} AS at, extract(epoch FROM clock_timestamp())::float8 * 1000 AS clock FROM unnest($1::text[]) x`, [[...known]]);
      if (c !== client) return;
      state.clockSkewMs = rows[0].clock - (sent + Date.now()) / 2;
      const times = new Map<string, string | null>(rows.map((r) => [r.x, r.at])), ready = held.filter((m) => known.has(m.x)), receivedAt = Date.now();
      held = held.filter((m) => !known.has(m.x));
      const failed = ready.find((m) => m.lost), emptied = ready.some((m) => m.emptied);
      if (failed || emptied) { await readAll(c, failed ? `the database could not report a change (${failed.lost})` : "the world was reset"); continue; }
      // One change per transaction and territory, in commit order: from the first `before` to the last `after`.
      const merged = new Map<string, CommittedChange>();
      for (const m of ready) {
        if (inSnapshot(m.x, snapshot)) continue;
        const key = `${m.x} ${m.id}`, first = merged.get(key);
        if (first) { first.base.after = m.a; first.plot.after = m.pa; continue; }
        const at = times.get(m.x) ?? null;
        merged.set(key, { transaction: m.x, parcelId: m.id, atUs: at ?? m.at, atSource: at ? "commit" : "statement", base: { before: m.b, after: m.a }, plot: { before: m.pb, after: m.pa }, receivedAt });
      }
      merged.forEach((change) => handlers.change(change));
    }
  }
  const schedule = () => {
    const c = client;
    if (!c || scheduled || state.state !== "connected") return;
    scheduled = true;
    busy = (async () => {
      if (again) { const { why } = again; again = null; await readAll(c, why); }
      await deliver(c);
    })().catch((e) => lost(c, (e as Error).message)).finally(() => { scheduled = false; if (client === c && (held.length || again)) schedule(); });
  };

  async function connect(why: string | null) {
    if (stopped) return;
    const c = new Client({ connectionString: databaseUrl, application_name: "continuum-observer", connectionTimeoutMillis: 5_000, query_timeout: 10_000 });
    client = c; held = []; again = null;
    Object.assign(state, { state: "connecting", reason: null });
    c.on("error", (e) => lost(c, e.message));
    c.on("end", () => lost(c, "it was closed"));
    c.on("notification", (n) => { if (n.payload) { held.push(JSON.parse(n.payload)); schedule(); } });
    try {
      await c.connect();
      name = `continuum_observe_${(await ask(c, "SELECT pg_backend_pid() pid")).rows[0].pid}`;
      state.commitTimes = (await ask(c, "SHOW track_commit_timestamp")).rows[0].track_commit_timestamp === "on";
      await ask(c, "SET lock_timeout = '2s'"); // never make the game queue behind the installation for longer
      for (const t of (await ask(c, STALE)).rows) await ask(c, `DROP TRIGGER IF EXISTS ${t.tgname} ON ${t.tab}`);
      await ask(c, `LISTEN ${name}`);
      for (const statement of INSTALL(name)) await ask(c, statement);
      await ask(c, "SET default_transaction_read_only = on");
      await readAll(c, why);
      if (why) state.reconnects++;
      state.state = "connected"; tries = 0;
      schedule();
    } catch (e) { lost(c, (e as Error).message); }
  }

  return {
    start(h) { handlers = h; void connect(null); },
    resync(why) { again = { why }; schedule(); },
    status: () => ({ ...state }),
    async stop() {
      stopped = true; state.state = "stopped"; clearTimeout(retry);
      const c = client; client = null;
      await busy;
      if (!c) return;
      await c.query("SET default_transaction_read_only = off").catch(() => undefined);
      for (const [trigger, table] of [[name, "territory_bases"], [`${name}_all`, "territory_bases"], [name, "parcels"]]) await c.query(`DROP TRIGGER IF EXISTS ${trigger} ON public.${table}`).catch(() => undefined);
      await c.end().catch(() => undefined);
    },
  };
}
