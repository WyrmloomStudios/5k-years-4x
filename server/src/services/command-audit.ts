import type { DB } from "../db/index.js";
import { commandAudit } from "../db/schema.js";

export type CommandAuditEntry = Omit<
  typeof commandAudit.$inferInsert,
  "id" | "createdAt"
>;

const MAX_RAW_LENGTH = 2000;
const MAX_DETAIL_LENGTH = 2000;

export async function recordCommand(
  executor: Pick<DB, "insert">,
  entry: CommandAuditEntry,
): Promise<void> {
  try {
    await executor.insert(commandAudit).values({
      ...entry,
      actorName: entry.actorName.slice(0, 64),
      command: entry.command.slice(0, 128),
      raw: entry.raw.slice(0, MAX_RAW_LENGTH),
      detail: entry.detail.slice(0, MAX_DETAIL_LENGTH),
      ipAddress: entry.ipAddress?.slice(0, 64) ?? null,
    });
  } catch (error) {
    console.error("[CommandAudit] failed to record", entry.command, error);
  }
}

export function auditOutcomeForStatus(
  statusCode: number,
): CommandAuditEntry["outcome"] {
  if (statusCode < 400) return "ok";
  if (statusCode === 401 || statusCode === 403) return "denied";
  if (statusCode === 429) return "rate_limited";
  if (statusCode < 500) return "invalid";
  return "failed";
}
