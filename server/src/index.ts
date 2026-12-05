(Symbol as any).metadata ??= Symbol.for("Symbol.metadata");

import "dotenv/config";
import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import { Server, matchMaker } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import authRoutes from "./routes/auth.controller.js";
import playerRoutes from "./routes/player.controller.js";
import { globalAuth } from "./middleware/global.middleware.js";
import { sanitizeOutgoingJson } from "./middleware/sanitize.middleware.js";
import servicesPlugin from "./plugins/services.plugin.js";
import kingdomsRoutes from "./routes/kingdoms.controller.js";
import { runResourceGenerationJob } from "./jobs/game.job.js";
import { runNpcSpawnerJob } from "./jobs/npc-spawner.job.js";
import { runNpcWanderJob } from "./jobs/npc-wander.job.js";
import { NPC_WANDER_TICK_MS } from "./config/npc.config.js";
import { runNodeSpawnerJob } from "./jobs/node-spawner.job.js";
import buildingRoutes from "./routes/building.controller.js";
import troopRoutes from "./routes/troop.controller.js";
import { rescheduleAllPendingTraining } from "./schedulers/troop.scheduler.js";
import { rescheduleAllPendingCrafting } from "./schedulers/crafting.scheduler.js";
import { rescheduleAllPendingBuildings } from "./schedulers/building.scheduler.js";
import adminRoutes from "./routes/admin.controller.js";
import marchRoutes from "./routes/march.controller.js";
import npcRoutes from "./routes/npc.controller.js";
import nodeRoutes from "./routes/node.controller.js";
import commanderRoutes from "./routes/commander.controller.js";
import chatRoutes from "./routes/chat.controller.js";
import inventoryRoutes from "./routes/inventory.controller.js";
import craftingRoutes from "./routes/crafting.controller.js";
import mailRoutes from "./routes/mail.controller.js";
import allianceRoutes from "./routes/alliance.controller.js";
import allianceBuildingRoutes from "./routes/alliance-building.controller.js";
import heraldryRoutes from "./routes/heraldry.controller.js";
import testRoutes from "./routes/test.controller.js";
import { rescheduleAllPendingMarches } from "./schedulers/march.scheduler.js";
import {
  rescheduleAllPendingAllianceBuildings,
  startAllianceBuildingReconciliation,
} from "./schedulers/alliance-building.scheduler.js";
import { startFollowTickLoop } from "./jobs/march-follow.job.js";
import { startMomentumTickLoop } from "./jobs/march-momentum.job.js";
import { startBattlefieldLoop } from "./jobs/battlefield.job.js";
import battlefieldRoutes from "./routes/battlefield.controller.js";
import { runMarchCleanupJob } from "./jobs/march-cleanup.job.js";
import { runKingdomPowerReconciliationJob } from "./jobs/kingdom-power.job.js";
import { roomRegistry } from "./registry/room.registry.js";
import { WorldRoom } from "./rooms/world.room.js";
import { resetInterruptedBattles } from "./services/battle.service.js";
import { seedStaticItems } from "./db/seeds/item-seed.seed.js";
import { seedWildNodes } from "./db/seeds/wild-nodes.seed.js";
import { db } from "./db/index.js";
import { warmTroopCatalog } from "./db/troop-catalog.js";

const app = Fastify({ logger: true });

await app.register(cors, {
  origin: "*",
});

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
  console.error(
    "JWT_SECRET must be set to at least 32 characters (server/.env). Generate one with:\n" +
      "  node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"",
  );
  process.exit(1);
}

await app.register(jwt, { secret: jwtSecret });

await app.register(servicesPlugin);

app.addHook("onRequest", globalAuth);
app.addHook("preSerialization", sanitizeOutgoingJson);

await app.register(import("@fastify/rate-limit"), {
  max: 100,
  errorResponseBuilder: () => ({
    error: "Too many requests — slow down",
  }),
});

await app.register(authRoutes, { prefix: "/auth" });
await app.register(playerRoutes, { prefix: "/players" });
await app.register(kingdomsRoutes, { prefix: "/kingdoms" });
await app.register(buildingRoutes, { prefix: "/buildings" });
await app.register(troopRoutes, { prefix: "/troops" });
await app.register(adminRoutes, { prefix: "/admin" });
await app.register(marchRoutes, { prefix: "/marches" });
await app.register(npcRoutes, { prefix: "/npcs" });
await app.register(nodeRoutes, { prefix: "/nodes" });
await app.register(battlefieldRoutes, { prefix: "/battlefields" });
await app.register(commanderRoutes, { prefix: "/commanders" });
await app.register(chatRoutes, { prefix: "/chat" });
await app.register(inventoryRoutes, { prefix: "/inventory" });
await app.register(craftingRoutes, { prefix: "/crafting" });
await app.register(mailRoutes, { prefix: "/mail" });
await app.register(allianceRoutes, { prefix: "/alliances" });
await app.register(allianceBuildingRoutes, { prefix: "/alliance-buildings" });
await app.register(heraldryRoutes, { prefix: "/heraldry" });
await app.register(testRoutes, { prefix: "/test" });

const MATCHMAKE_METHODS = new Set([
  "joinOrCreate",
  "join",
  "joinById",
  "reconnect",
]);

app.post<{ Params: { method: string; roomName: string } }>(
  "/matchmake/:method/:roomName",
  async (req, reply) => {
    const { method, roomName } = req.params;
    if (!MATCHMAKE_METHODS.has(method) || roomName !== "world") {
      reply.status(400);
      return { error: "Unsupported matchmaking request" };
    }

    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) v.forEach((vv) => headers.append(k, vv));
      else if (v != null) headers.set(k, String(v));
    }

    const authHeader = headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7)
      : authHeader;

    try {
      const result = await matchMaker.controller.invokeMethod(
        method,
        roomName,
        (req.body ?? {}) as any,
        {
          token,
          headers,
          ip: req.ip,
          req: req.raw,
        },
      );
      return result;
    } catch (e: any) {
      reply.status(e.code ?? 500);
      return { code: e.code, error: e.message };
    }
  },
);

app.options("/matchmake/*", async (_req, reply) => {
  reply.headers(matchMaker.controller.DEFAULT_CORS_HEADERS).status(204).send();
});

await app.ready();

const gameServer = new Server({
  transport: new WebSocketTransport({ server: app.server }),
});

roomRegistry.setApp(app);

gameServer.define("world", WorldRoom).on("create", (room: WorldRoom) => {
  console.log("[Server] WorldRoom created");
  roomRegistry.setWorldRoom(room);
});

const PORT = Number(process.env.PORT) || 3000;

const guard = (name: string, job: () => Promise<unknown>) => () =>
  job().catch((err) => console.error(`[${name}] job failed:`, err));
const resourceJob = guard("ResourceGen", runResourceGenerationJob);
const npcJob = guard("NpcSpawner", runNpcSpawnerJob);
const npcWanderJob = guard("NpcWander", runNpcWanderJob);
const nodeJob = guard("Nodes", runNodeSpawnerJob);
const marchCleanupJob = guard("MarchCleanup", runMarchCleanupJob);
const kingdomPowerJob = guard("KingdomPower", runKingdomPowerReconciliationJob);

try {
  await guard("BattleReset", resetInterruptedBattles)();
  await Promise.all([
    warmTroopCatalog(db),
    guard("ItemSeed", () => seedStaticItems(db))(),
    guard("WildSeed", () => seedWildNodes(db))(),
    resourceJob(),
    npcJob(),
    nodeJob(),
    guard("TroopScheduler", rescheduleAllPendingTraining)(),
    guard("CraftingScheduler", rescheduleAllPendingCrafting)(),
    guard("BuildingScheduler", rescheduleAllPendingBuildings)(),
    guard("MarchScheduler", rescheduleAllPendingMarches)(),
    guard("AllianceBuildingScheduler", rescheduleAllPendingAllianceBuildings)(),
  ]);
  startAllianceBuildingReconciliation();
  await kingdomPowerJob();
  startFollowTickLoop();
  startMomentumTickLoop();
  startBattlefieldLoop(app.battlefields);

  await app.listen({ port: PORT, host: "0.0.0.0" });

  setInterval(resourceJob, 5 * 60 * 1000);
  setInterval(npcJob, 60 * 1000);
  setInterval(npcWanderJob, NPC_WANDER_TICK_MS);
  setInterval(nodeJob, 60 * 1000);
  setInterval(marchCleanupJob, 60 * 60 * 1000);
  setInterval(kingdomPowerJob, 15 * 60 * 1000);
  marchCleanupJob();
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`🎮 Colyseus running on ws://localhost:${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
