/**
 * All plot rows, reading in full only those that changed since the last time. PostgreSQL gives every version of a
 * row its own place and transaction (ctid, xmin); while both are the same, so is the row, whoever wrote it. The
 * stamps are looked at in the database every time, so this is never older than a plain read.
 */
import { getTableColumns, inArray, sql } from "drizzle-orm";
import type { db as Database } from "../db";
import { parcels } from "../db-schema";
import type { ParcelRow } from "./game-rules";

const STAMP = sql<string>`${parcels}.ctid::text || ':' || ${parcels}.xmin::text`;
/** Plots are compared in groups first, so a quiet world costs one short answer instead of 21,000 stamps. */
const GROUP_SIZE = 256;
const GROUP = sql<number>`(${parcels.plotId} / ${sql.raw(String(GROUP_SIZE))})`;
const DIGEST = sql<string>`md5(string_agg(${parcels}.id || ${STAMP}, ',' order by ${parcels.plotId}, ${parcels}.id))`;
const groupOf = (row: ParcelRow) => Math.trunc(row.plotId / GROUP_SIZE);
/** With more changes than this, one full read is cheaper than a long list of ids. */
const FULL_READ_ABOVE = 2_000;

export class ParcelRows {
  private known = new Map<string, { stamp: string; row: ParcelRow }>();
  private digests = new Map<number, string>();
  /** Rows read in full by the last call. */
  lastRead = 0;

  constructor(private readonly db: typeof Database) {}

  async all(): Promise<ParcelRow[]> {
    if (!this.known.size) return this.readAll();
    const groups = await this.db.select({ group: GROUP, digest: DIGEST }).from(parcels).groupBy(sql`1`);
    const moved = groups.filter((g) => this.digests.get(g.group) !== g.digest).map((g) => g.group);
    const digests = new Map(groups.map((g) => [g.group, g.digest]));
    if (moved.length || digests.size !== this.digests.size) {
      // Read after the digest, so what is kept is at least as new: a change in between shows up again next time.
      const stamps = moved.length ? await this.db.select({ id: parcels.id, group: GROUP, stamp: STAMP }).from(parcels).where(inArray(GROUP, moved)) : [];
      const changed = stamps.filter((s) => this.known.get(s.id)?.stamp !== s.stamp).map((s) => s.id);
      if (changed.length > FULL_READ_ABOVE) return this.readAll();
      const fresh = new Map((changed.length ? await this.read(changed) : []).map((r) => [r.row.id, r]));
      this.lastRead = fresh.size;
      const gone = new Set(moved), next: typeof this.known = new Map();
      for (const [id, entry] of this.known) { const g = groupOf(entry.row); if (digests.has(g) && !gone.has(g)) next.set(id, entry); }
      for (const { id, stamp } of stamps) {
        const was = this.known.get(id), entry = fresh.get(id) ?? (was?.stamp === stamp ? was : undefined);
        if (entry) next.set(id, entry); // neither: deleted between the two reads
      }
      this.known = next;
    } else this.lastRead = 0;
    this.digests = digests;
    return this.rows();
  }

  private async read(ids?: string[]) {
    const query = this.db.select({ ...getTableColumns(parcels), stamp: STAMP }).from(parcels);
    return (await (ids ? query.where(inArray(parcels.id, ids)) : query)).map(({ stamp, ...row }) => ({ stamp, row: row as ParcelRow }));
  }

  private async readAll(): Promise<ParcelRow[]> {
    // The digests are left for the next call to compare: they would describe another moment than these rows.
    const all = await this.read();
    this.lastRead = all.length;
    this.digests = new Map();
    this.known = new Map(all.map((r) => [r.row.id, r]));
    return this.rows();
  }

  /** Copies, so nothing a caller does to its answer reaches the next one. */
  private rows(): ParcelRow[] {
    return Array.from(this.known.values(), ({ row }) => ({ ...row, improvements: row.improvements?.length ? structuredClone(row.improvements) : [] }));
  }
}
