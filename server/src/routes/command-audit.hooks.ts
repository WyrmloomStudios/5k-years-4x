import type { FastifyReply, FastifyRequest } from "fastify";
import { db } from "../db/index.js";
import {
  auditOutcomeForStatus,
  recordCommand,
  type CommandAuditEntry,
} from "../services/command-audit.js";

const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export async function auditRequest(
  req: FastifyRequest,
  reply: FastifyReply,
  actor: Pick<CommandAuditEntry, "source" | "actorName">,
): Promise<void> {
  const body = req.body === undefined ? "" : ` ${JSON.stringify(req.body)}`;
  const params = (req.params ?? {}) as Record<string, unknown>;
  const kingdomParam =
    typeof params.kingdomId === "string" && UUID_PATTERN.test(params.kingdomId)
      ? params.kingdomId
      : null;
  await recordCommand(db, {
    source: actor.source,
    playerId: null,
    actorName: actor.actorName,
    actorRole: null,
    command: `${req.method} ${req.routeOptions.url ?? req.url}`,
    raw: `${req.method} ${req.url}${body}`,
    targetKingdomId: kingdomParam,
    outcome: auditOutcomeForStatus(reply.statusCode),
    detail: `HTTP ${reply.statusCode}`,
    ipAddress: req.ip,
  });
}
