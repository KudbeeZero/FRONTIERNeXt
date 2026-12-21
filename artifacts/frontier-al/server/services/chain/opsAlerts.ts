/**
 * Persistent operator alerts.
 *
 * A console line scrolls away. A stuck purchase, a payment that disagrees with its record,
 * or a refund that may have been sent needs a durable, queryable record that stays until a
 * person acknowledges it. An open alert is unique per (kind, subject): repeats raise the
 * occurrence count and refresh the message, so one stuck row cannot flood the table.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db as defaultDb } from "../../db";
import { opsAlerts } from "../../db-schema";

type Db = NonNullable<typeof defaultDb>;

export interface OpsAlertInput {
  kind: string;
  subject: string;
  message: string;
}

export async function raiseOpsAlertWith(database: Db, alert: OpsAlertInput, now: number = Date.now()): Promise<void> {
  await database
    .insert(opsAlerts)
    .values({
      id: randomUUID(),
      kind: alert.kind.slice(0, 40),
      subject: alert.subject,
      message: alert.message.slice(0, 1000),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [opsAlerts.kind, opsAlerts.subject],
      targetWhere: sql`${opsAlerts.acknowledgedAt} is null`,
      set: {
        occurrences: sql`${opsAlerts.occurrences} + 1`,
        message: alert.message.slice(0, 1000),
        updatedAt: now,
      },
    });
}

/**
 * Best effort: an alert must never make the operation it describes fail, so a database
 * error here is logged and swallowed. The console line is always written by the caller.
 */
export async function raiseOpsAlert(alert: OpsAlertInput): Promise<void> {
  try {
    await raiseOpsAlertWith(defaultDb, alert);
  } catch (error) {
    console.error("[opsAlerts] could not persist an alert:", error instanceof Error ? error.message : error);
  }
}
