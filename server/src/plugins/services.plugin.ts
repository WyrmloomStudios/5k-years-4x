import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { db, type DB } from "../db/index.js";
import { AllianceService } from "../services/alliance.service.js";
import { AllianceBuildingService } from "../services/alliance-building.service.js";
import { AuthService } from "../services/auth.service.js";
import { PlayerService } from "../services/player.service.js";
import { KingdomsService } from "../services/kingdoms.service.js";
import { BuildingService } from "../services/building.service.js";
import { TroopService } from "../services/troop.service.js";
import { MarchService } from "../services/march.service.js";
import { NpcService } from "../services/npc.service.js";
import { NodeService } from "../services/node.service.js";
import { BattlefieldService } from "../services/battlefield.service.js";
import { ResourceNodeService } from "../services/resource-node.service.js";
import { CommanderService } from "../services/commander.service.js";
import { ChatService } from "../services/chat.service.js";
import { HeraldryService } from "../services/heraldry.service.js";
import { ItemService } from "../services/item.service.js";
import { EquipmentService } from "../services/equipment.service.js";
import { CraftingService } from "../services/crafting.service.js";
import { MailService } from "../services/mail.service.js";
import { TranslationService } from "../services/translation.service.js";
import { getRedis } from "../redis/index.js";

declare module "fastify" {
  interface FastifyInstance {
    alliances: AllianceService;
    allianceBuildings: AllianceBuildingService;
    auth: AuthService;
    players: PlayerService;
    kingdoms: KingdomsService;
    buildings: BuildingService;
    troops: TroopService;
    marches: MarchService;
    npcs: NpcService;
    nodes: NodeService;
    battlefields: BattlefieldService;
    resourceNodes: ResourceNodeService;
    commanders: CommanderService;
    chat: ChatService;
    heraldry: HeraldryService;
    items: ItemService;
    equipment: EquipmentService;
    crafting: CraftingService;
    mail: MailService;
    translation: TranslationService | null;
  }
}

export function registerServices(app: FastifyInstance, database: DB = db) {
  app.decorate("alliances", new AllianceService(database));
  app.decorate("allianceBuildings", new AllianceBuildingService(database));
  app.decorate("auth", new AuthService(database));
  app.decorate("players", new PlayerService(database));
  app.decorate("kingdoms", new KingdomsService(database));
  app.decorate("buildings", new BuildingService(database));
  app.decorate("troops", new TroopService(database));
  app.decorate("marches", new MarchService(database));
  app.decorate("npcs", new NpcService(database));
  app.decorate("nodes", new NodeService(database));
  app.decorate("resourceNodes", new ResourceNodeService(database));
  app.decorate("commanders", new CommanderService(database));
  app.decorate("chat", new ChatService(database));
  app.decorate("heraldry", new HeraldryService(database));
  app.decorate("items", new ItemService(database));
  app.decorate("equipment", new EquipmentService(database));
  app.decorate("crafting", new CraftingService(database));
  app.decorate("battlefields", new BattlefieldService(database));
  app.decorate("mail", new MailService(database));
  app.decorate("translation", TranslationService.fromEnv(getRedis()));
}

export default fp(async (app) => {
  registerServices(app);
});
