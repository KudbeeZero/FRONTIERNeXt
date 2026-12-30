/** Invitations and tester accounts of the private alpha. A code or key is shown once; the database keeps only its hash. */
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { alphaAccounts, alphaInvites, players } from "../db-schema";

export class AlphaError extends Error { constructor(message: string, readonly status = 400) { super(message); } }

const LETTERS = "ACDEFGHJKMNPQRTUVWXY34679"; // nothing that looks like something else: no 0/O, 1/I/L, 2/Z, 5/S, 8/B
/** 20 characters, about 93 bits: not guessable, and readable over the phone. */
export const newCode = (): string => Array.from({ length: 20 }, (_, i) => (i && i % 5 === 0 ? "-" : "") + LETTERS[randomInt(LETTERS.length)]).join("");
const clean = (code: unknown): string => (typeof code === "string" && code.length <= 60 ? code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "");
const hash = (kind: "invite" | "key", code: unknown): string => createHash("sha256").update(`frontier-alpha:${kind}:${clean(code)}`).digest("hex");

export function cleanName(value: unknown): string {
  const name = typeof value === "string" ? value.normalize("NFKC").replace(/\s+/g, " ").trim() : "";
  if (name.length < 2 || name.length > 24 || !/^[\p{L}\p{N}][\p{L}\p{N} '._-]*$/u.test(name)) throw new AlphaError("Choose a name of 2 to 24 letters or numbers.");
  return name;
}

const DAY = 86_400_000, CACHE_MS = 10_000;
export interface AlphaStorage { getOrCreatePlayerByAddress(address: string): Promise<{ id: string }> }

export class AlphaService {
  private seen = new Map<string, { at: number; active: boolean; from: number }>();
  constructor(private db: any, private storage: AlphaStorage, private now: () => number = Date.now) {}

  async invite(label: unknown, days: unknown) {
    const code = newCode(), now = this.now(), length = Number.isFinite(Number(days)) ? Math.min(60, Math.max(1, Math.round(Number(days)))) : 14;
    const row = { id: randomUUID(), codeHash: hash("invite", code), label: String(label ?? "").slice(0, 80), createdAt: now, expiresAt: now + length * DAY };
    await this.db.insert(alphaInvites).values(row);
    return { id: row.id, code, label: row.label, expiresAt: row.expiresAt };
  }

  async revoke(id: string) {
    const done = await this.db.update(alphaInvites).set({ revokedAt: this.now() }).where(and(eq(alphaInvites.id, id), isNull(alphaInvites.usedAt), isNull(alphaInvites.revokedAt))).returning({ id: alphaInvites.id });
    if (!done.length) throw new AlphaError("That invitation is already used, revoked or unknown.", 409);
  }

  /** One invitation makes exactly one account, also when it is sent twice at the same moment. */
  async join(code: unknown, wanted: unknown) {
    const name = cleanName(wanted), now = this.now(), key = newCode(), address = `ALPHA-${randomBytes(12).toString("hex")}`, id = randomUUID();
    await this.db.transaction(async (tx: any) => {
      const [invite] = await tx.update(alphaInvites).set({ usedAt: now })
        .where(and(eq(alphaInvites.codeHash, hash("invite", code)), isNull(alphaInvites.usedAt), isNull(alphaInvites.revokedAt), gt(alphaInvites.expiresAt, now))).returning({ id: alphaInvites.id });
      if (!invite) throw new AlphaError("This invitation is not valid. It may be used, expired or mistyped.", 403);
      await tx.insert(alphaAccounts).values({ id, inviteId: invite.id, address, name, keyHash: hash("key", key), createdAt: now, lastSeenAt: now });
    });
    return { ...(await this.open({ id, address, name, playerId: null })), key };
  }

  async enter(key: unknown) {
    const [account] = await this.db.select().from(alphaAccounts).where(eq(alphaAccounts.keyHash, hash("key", key)));
    if (!account) throw new AlphaError("This key is not known. Check it, or ask for a new one.", 403);
    if (account.disabledAt) throw new AlphaError("This account is switched off. Ask the person who invited you.", 403);
    return this.open(account);
  }

  /** The player is made on first use, so an account whose creation was interrupted completes itself at the next sign-in. */
  private async open(account: { id: string; address: string; name: string; playerId: string | null }) {
    const player = await this.storage.getOrCreatePlayerByAddress(account.address);
    if (account.playerId !== player.id) await this.db.update(players).set({ name: account.name }).where(eq(players.id, player.id));
    await this.db.update(alphaAccounts).set({ playerId: player.id, lastSeenAt: this.now() }).where(eq(alphaAccounts.id, account.id));
    this.seen.delete(player.id);
    return { address: account.address, playerId: player.id, name: account.name };
  }

  /** Is this session still welcome? Switching an account off or giving it a new key ends its older sessions. */
  async active(playerId: string, issuedAt: number): Promise<boolean> {
    let known = this.seen.get(playerId);
    if (!known || this.now() - known.at > CACHE_MS) {
      const [row] = await this.db.select({ off: alphaAccounts.disabledAt, from: alphaAccounts.sessionsFrom }).from(alphaAccounts).where(eq(alphaAccounts.playerId, playerId));
      known = { at: this.now(), active: !!row && row.off === null, from: row?.from ?? 0 };
      this.seen.set(playerId, known);
    }
    return known.active && issuedAt >= known.from;
  }

  async setDisabled(id: string, off: boolean): Promise<string | null> {
    return this.change(id, off ? { disabledAt: this.now(), sessionsFrom: this.now() + 1 } : { disabledAt: null });
  }

  async resetKey(id: string): Promise<{ key: string; playerId: string | null }> {
    const key = newCode();
    return { key, playerId: await this.change(id, { keyHash: hash("key", key), sessionsFrom: this.now() + 1 }) };
  }

  private async change(id: string, set: object): Promise<string | null> {
    const [row] = await this.db.update(alphaAccounts).set(set).where(eq(alphaAccounts.id, id)).returning({ playerId: alphaAccounts.playerId });
    if (!row) throw new AlphaError("Unknown account.", 404);
    if (row.playerId) this.seen.delete(row.playerId);
    return row.playerId;
  }

  async overview() {
    const invites = await this.db.select({ id: alphaInvites.id, label: alphaInvites.label, createdAt: alphaInvites.createdAt, expiresAt: alphaInvites.expiresAt, revokedAt: alphaInvites.revokedAt, usedAt: alphaInvites.usedAt }).from(alphaInvites).orderBy(desc(alphaInvites.createdAt)).limit(200);
    const accounts = await this.db.select({ id: alphaAccounts.id, inviteId: alphaAccounts.inviteId, name: alphaAccounts.name, createdAt: alphaAccounts.createdAt, lastSeenAt: alphaAccounts.lastSeenAt, disabledAt: alphaAccounts.disabledAt }).from(alphaAccounts).orderBy(desc(alphaAccounts.createdAt)).limit(200);
    return { now: this.now(), invites, accounts };
  }
}
