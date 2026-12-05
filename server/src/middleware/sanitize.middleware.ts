import type { FastifyReply, FastifyRequest } from "fastify";

export function omitPasswordHash(payload: unknown): unknown {
  if (payload === null || payload === undefined) return payload;
  if (payload instanceof Date) return payload;

  if (Array.isArray(payload)) return payload.map(omitPasswordHash);
  if (typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (key === "passwordHash") continue;
      next[key] = omitPasswordHash(value);
    }
    return next;
  }
  return payload;
}

export function omitEmail(payload: unknown): unknown {
  if (payload === null || payload === undefined) return payload;
  if (payload instanceof Date) return payload;
  if (Array.isArray(payload)) return payload.map(omitEmail);
  if (typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (key === "email") continue;
      next[key] = omitEmail(value);
    }
    return next;
  }
  return payload;
}

export async function sanitizeOutgoingJson(
  _req: FastifyRequest,
  _reply: FastifyReply,
  payload: unknown,
) {
  payload = omitEmail(payload);
  payload = omitPasswordHash(payload);
  return payload;
}
