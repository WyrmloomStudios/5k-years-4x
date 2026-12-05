import jwt from "@fastify/jwt";
import Fastify, { type FastifyInstance } from "fastify";
import { globalAuth } from "../middleware/global.middleware.js";
import { sanitizeOutgoingJson } from "../middleware/sanitize.middleware.js";
import { registerServices } from "../plugins/services.plugin.js";
import { testDb } from "./db.js";

export const TEST_JWT_SECRET = "test-secret";

export async function buildTestApp(routes: { plugin: any; prefix: string }[]) {
  const app = Fastify();
  await app.register(jwt, { secret: TEST_JWT_SECRET });
  registerServices(app, testDb);
  app.addHook("onRequest", globalAuth);
  app.addHook("preSerialization", sanitizeOutgoingJson);
  for (const r of routes) await app.register(r.plugin, { prefix: r.prefix });
  await app.ready();
  return app;
}

export function authHeader(
  app: FastifyInstance,
  playerId: string,
  kingdomId: string,
) {
  const token = app.jwt.sign({ playerId, kingdomId }, { expiresIn: "1h" });
  return { authorization: `Bearer ${token}` };
}
