import {
  pgTable,
  uuid,
  varchar,
  integer,
  bigint,
  boolean,
  timestamp,
  pgEnum,
  index,
  uniqueIndex,
  check,
  real,
  text,
  jsonb,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

export const allianceRankEnum = pgEnum("alliance_rank", [
  "r1",
  "r2",
  "r3",
  "r4",
  "chancellor",
  "warlord",
  "diplomat",
  "marshal",
  "leader",
]);

export const allianceRequestKindEnum = pgEnum("alliance_request_kind", [
  "invite",
  "application",
]);

export const allianceRequestStatusEnum = pgEnum("alliance_request_status", [
  "pending",
  "accepted",
  "declined",
]);

export const allianceJoinTypeEnum = pgEnum("alliance_join_type", [
  "open",
  "application",
  "invite_only",
]);

export const heraldryLayerEnum = pgEnum("heraldry_layer", [
  "trim",
  "background",
  "emblem",
]);

export const buildingTypeEnum = pgEnum("building_type", [
  "castle",
  "farm",
  "lumber_mill",
  "mine",
  "iron_mine",
  "gold_vault",
  "barracks",
  "wall",
  "academy",
  "hospital",
  "smithy",
  "storehouse",
  "path",
]);

export const troopTypeEnum = pgEnum("troop_type", [
  "infantry",
  "cavalry",
  "archer",
  "spearmen",
  "siege",
]);

export const marchTypeEnum = pgEnum("march_type", [
  "attack",
  "reinforce",
  "gather",
  "build",
]);

export const marchStatusEnum = pgEnum("march_status", [
  "marching",
  "holding",
  "sieging",
  "battling",
  "returning",
  "arrived",
  "reinforcing",
  "rallying",
  "broken",
  "gathering",
  "garrisoned",
]);

export const marchStanceEnum = pgEnum("march_stance", ["normal", "blockade"]);

export const siegeStatusEnum = pgEnum("siege_status", [
  "none",
  "camping",
  "engaging",
  "broken",
]);

export const npcTypeEnum = pgEnum("npc_type", [
  "barbarian_camp",
  "barbarian_horde",
  "warlord",
  "dummy",
]);

export const npcStatusEnum = pgEnum("npc_status", [
  "idle",
  "engaging",
  "defeated",
]);

export const npcClassificationEnum = pgEnum("npc_classification", [
  "normal",
  "elite",
  "rare",
  "rare_elite",
  "boss",
]);

export const skillTypeEnum = pgEnum("skill_type", [
  "active",
  "passive",
  "triggered",
]);

export const rarityEnum = pgEnum("rarity", [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
]);

export const itemTypeEnum = pgEnum("item_type", [
  "equipment",
  "consumable",
  "material",
  "currency",
  "medal",
  "ammunition",
]);

export const equipmentSlotEnum = pgEnum("equipment_slot", [
  "weapon",
  "armor",
  "helmet",
  "boots",
  "accessory",
  "banner",
  "arrows",
  "bolts",
]);

export type EquipmentSlot = (typeof equipmentSlotEnum.enumValues)[number];

export const commanderSpecializationEnum = pgEnum("commander_specialization", [
  "dps",
  "tank",
  "support",
  "infantry",
  "cavalry",
  "archer",
  "spearmen",
  "healer",
  "buff",
  "field",
  "debuff",
  "siege",
  "hybrid",
  "garrison",
  "conquest",
  "raiding",
  "gathering",
  "skill",
  "merchant",
  "spy",
  "control",
  "rally",
  "slayer",
]);

export type CommanderSpecialization =
  (typeof commanderSpecializationEnum.enumValues)[number];

export const messageChannelEnum = pgEnum("message_channel", [
  "alliance",
  "kingdom",
  "player",
  "group",
]);

export const mailCategoryEnum = pgEnum("mail_category", [
  "war",
  "alliance",
  "diplomacy",
  "kingdom",
  "trade",
  "system",
]);

export const skillTargetTypeEnum = pgEnum("skill_target_type", [
  "single",
  "area",
  "self",
]);

export type SkillType = (typeof skillTypeEnum.enumValues)[number];
export type SkillTargetType = (typeof skillTargetTypeEnum.enumValues)[number];

export const resourceEnum = pgEnum("resource", [
  "food",
  "wood",
  "stone",
  "iron",
]);

export type CommanderAttribute =
  | "strength"
  | "dexterity"
  | "agility"
  | "intelligence"
  | "siege"
  | "leadership";

export type GearAttributes = Partial<Record<CommanderAttribute, number>>;

export type SkillAttribute =
  | "strength"
  | "intelligence"
  | "dexterity"
  | "siege"
  | "leadership"
  | "agility"
  | "attack"
  | "defense"
  | "health"
  | "speed";

export type LevelCurve =
  | { type: "linear"; base: number; step: number }
  | { type: "geometric"; base: number; factor: number }
  | { type: "table"; values: number[] };

export type ValueFormula = {
  curve: LevelCurve;
  attributes?: Array<{ attribute: SkillAttribute; coefficient: number }>;
};

export type TroopType = (typeof troopTypeEnum.enumValues)[number];

export type TroopTypeStat = `${TroopType}${"Attack" | "Defense" | "Health"}`;

export type BuffableStat =
  | TroopTypeStat
  | "marchSpeed"
  | "attackSpeed"
  | "critChance"
  | "strength"
  | "intelligence"
  | "dexterity"
  | "siege"
  | "leadership"
  | "agility"
  | "attack"
  | "defense"
  | "health"
  | "speed"
  | "critDamage"
  | "blockChance"
  | "evasionChance"
  | "hitChance"
  | "damageTaken"
  | "healingReceived"
  | "skillDamage"
  | "chargeDamage"
  | "materialUpgradeChance"
  | "troopLoadCapacity";

export type EffectTrigger =
  | "on_crit"
  | "on_attack"
  | "on_evade"
  | "on_block"
  | "on_heal"
  | "on_interval"
  | "on_health_below"
  | "on_health_above"
  | "on_dot_damage"
  | "on_charge";

export type ControlStatus =
  | "stun"
  | "root"
  | "slow"
  | "silence"
  | "disarm"
  | "taunt"
  | "fear"
  | "invisible";

export type DamageOverTime = "bleed" | "poison" | "burn";

export type SkillDamageType = "physical" | "magical" | "true";

export type BattleMarker = "healed" | "evade" | "block";

export type StatusMarker = ControlStatus | BattleMarker;

export type EffectStatus = ControlStatus | DamageOverTime;

export type EffectScope = "any" | "army" | "skill";

export type HealPriority = "self" | "allies";

export type MarchTarget =
  "kingdom" | "npc" | "resource_node" | "march" | "alliance_building";

export type EffectKind =
  | "damage"
  | "heal"
  | "shield"
  | "stat_buff"
  | "stat_debuff"
  | "stat_convert"
  | "control"
  | "dot"
  | "range"
  | "rage"
  | "cleave"
  | "guaranteed_crit"
  | "crit_to_dot"
  | "leech"
  | "cleanse"
  | "dot_advance"
  | "rage_drain"
  | "momentum"
  | "decoy_rally";

export type SkillEffect = {
  kind: EffectKind;
  amount: ValueFormula | null;
  stat: BuffableStat | null;
  fromStat: BuffableStat | null;
  fromAmount: ValueFormula | null;
  status: EffectStatus | null;
  scope: EffectScope | null;
  chance: ValueFormula | null;
  tick: ValueFormula | null;
  duration: ValueFormula | null;
  healthThreshold: ValueFormula | null;
  healPriority: HealPriority | null;
  triggers: EffectTrigger[];
  requiresStatuses: EffectStatus[];
  requiresTargets: MarchTarget[];
  targets: ValueFormula | null;
  damageType: SkillDamageType | null;
  stacking?: boolean;
  requiresFlank?: boolean;
};

export type MarchMomentum = {
  since: string | null;
  tickSeconds: number;
  maxStacks: number;
  speedPerStackPercent: number;
  display?: {
    skillId: string;
    name: string;
    iconKey: string | null;
    perStack: { stat: string; amount: number }[];
  };
};

export const nodeCategoryEnum = pgEnum("node_category", ["resource", "wild"]);

export const nodeStatusEnum = pgEnum("node_status", ["active", "depleted"]);

export const factionEnum = pgEnum("faction", ["orc", "human", "dwarf"]);

export const playerRoleEnum = pgEnum("player_role", [
  "player",
  "moderator",
  "gamemaster",
  "admin",
]);

export type PlayerRole = (typeof playerRoleEnum.enumValues)[number];

export const commandSourceEnum = pgEnum("command_source", [
  "chat",
  "admin_api",
  "dev_api",
]);

export const commandOutcomeEnum = pgEnum("command_outcome", [
  "ok",
  "denied",
  "rate_limited",
  "disabled",
  "unknown",
  "invalid",
  "failed",
]);

export const targetLanguageEnum = pgEnum("target_language", [
  "EN-US",
  "ES",
  "PT-BR",
  "ZH-HANS",
  "RU",
  "FR",
  "KO",
  "DE",
  "JA",
  "TR",
  "VI",
  "AR",
]);

export const players = pgTable(
  "players",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    username: varchar("username", { length: 32 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    role: playerRoleEnum("role").default("player").notNull(),
    preferredLanguage: targetLanguageEnum("preferred_language")
      .default("EN-US")
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    isMuted: boolean("is_muted").default(false).notNull(),
    mutedUntil: timestamp("muted_until"),
    mutedReason: text("muted_reason"),
    mutedByPlayerId: uuid("muted_by_player_id").references(
      (): AnyPgColumn => players.id,
    ),
    mutedAt: timestamp("muted_at"),
    isBanned: boolean("is_banned").default(false).notNull(),
    bannedUntil: timestamp("banned_until"),
    bannedReason: text("banned_reason"),
    bannedByPlayerId: uuid("banned_by_player_id").references(
      (): AnyPgColumn => players.id,
    ),
    bannedAt: timestamp("banned_at"),
  },
  (t) => [
    uniqueIndex("players_email_idx").on(t.email),
    uniqueIndex("players_username_idx").on(t.username),
  ],
);

export const kingdomStats = pgTable(
  "kingdom_stats",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kingdomId: uuid("kingdom_id")
      .notNull()
      .references(() => kingdoms.id, { onDelete: "cascade" }),
    kills: integer("kills").default(0).notNull(),
    woundedGiven: integer("wounded_given").default(0).notNull(),
    woundedReceived: integer("wounded_received").default(0).notNull(),
    deaths: integer("deaths").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("kingdom_stats_kingdom_idx").on(t.kingdomId)],
);

export const commandAudit = pgTable(
  "command_audit",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: commandSourceEnum("source").notNull(),
    playerId: uuid("player_id").references(() => players.id, {
      onDelete: "set null",
    }),
    actorName: varchar("actor_name", { length: 64 }).notNull(),
    actorRole: playerRoleEnum("actor_role"),
    command: varchar("command", { length: 128 }).notNull(),
    raw: text("raw").notNull(),
    targetKingdomId: uuid("target_kingdom_id"),
    outcome: commandOutcomeEnum("outcome").notNull(),
    detail: text("detail").notNull(),
    ipAddress: varchar("ip_address", { length: 64 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("command_audit_player_idx").on(t.playerId, t.createdAt),
    index("command_audit_created_idx").on(t.createdAt),
  ],
);

export const kingdoms = pgTable(
  "kingdoms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 64 }).notNull(),
    mapX: integer("map_x").notNull(),
    mapY: integer("map_y").notNull(),
    faction: factionEnum("faction").default("orc").notNull(),

    food: bigint("food", { mode: "number" }).default(500).notNull(),
    wood: bigint("wood", { mode: "number" }).default(500).notNull(),
    stone: bigint("stone", { mode: "number" }).default(500).notNull(),
    iron: bigint("iron", { mode: "number" }).default(500).notNull(),

    gold: bigint("gold", { mode: "number" }).default(100).notNull(),

    foodPerHour: integer("food_per_hour").default(100).notNull(),
    woodPerHour: integer("wood_per_hour").default(100).notNull(),
    stonePerHour: integer("stone_per_hour").default(100).notNull(),
    ironPerHour: integer("iron_per_hour").default(100).notNull(),
    goldPerHour: integer("gold_per_hour").default(50).notNull(),

    totalPower: bigint("total_power", { mode: "number" }).default(0).notNull(),

    resourcesLastCalculatedAt: timestamp("resources_last_calculated_at")
      .defaultNow()
      .notNull(),

    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("kingdoms_player_idx").on(t.playerId),
    uniqueIndex("kingdoms_coords_idx").on(t.mapX, t.mapY),
    uniqueIndex("kingdoms_name_idx").on(t.name),
  ],
);

export const buildings = pgTable(
  "buildings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kingdomId: uuid("kingdom_id")
      .notNull()
      .references(() => kingdoms.id, { onDelete: "cascade" }),
    type: buildingTypeEnum("type").notNull(),
    level: integer("level").default(1).notNull(),

    x: real("x").notNull(),
    z: real("z").notNull(),
    rotation: integer("rotation").default(0).notNull(),
    isUpgrading: boolean("is_upgrading").default(false).notNull(),
    upgradeStartedAt: timestamp("upgrade_started_at"),
    upgradeFinishesAt: timestamp("upgrade_finishes_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("buildings_kingdom_idx").on(t.kingdomId),
    index("buildings_upgrade_finish_idx").on(t.upgradeFinishesAt),
  ],
);

export const alliances = pgTable(
  "alliances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 64 }).notNull(),
    tag: varchar("tag", { length: 5 }).notNull(),
    description: varchar("description", { length: 200 }).default("").notNull(),
    language: targetLanguageEnum("language").default("EN-US").notNull(),
    joinType: allianceJoinTypeEnum("join_type")
      .default("application")
      .notNull(),
    leaderPlayerId: uuid("leader_player_id")
      .notNull()
      .references(() => players.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("alliances_tag_idx").on(t.tag),
    uniqueIndex("alliances_name_idx").on(t.name),
  ],
);

export const allianceMembers = pgTable(
  "alliance_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    allianceId: uuid("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    rank: allianceRankEnum("rank").default("r1").notNull(),
    joinedAt: timestamp("joined_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("alliance_members_player_idx").on(t.playerId),
    uniqueIndex("alliance_members_office_idx")
      .on(t.allianceId, t.rank)
      .where(
        sql`${t.rank} in ('leader', 'marshal', 'diplomat', 'warlord', 'chancellor')`,
      ),
    index("alliance_members_alliance_rank_idx").on(t.allianceId, t.rank),
  ],
);

export const allianceRequests = pgTable(
  "alliance_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    allianceId: uuid("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    kind: allianceRequestKindEnum("kind").notNull(),
    status: allianceRequestStatusEnum("status").default("pending").notNull(),
    message: text("message").default("").notNull(),
    createdByPlayerId: uuid("created_by_player_id")
      .notNull()
      .references(() => players.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    resolvedAt: timestamp("resolved_at"),
    resolvedByPlayerId: uuid("resolved_by_player_id").references(
      () => players.id,
    ),
  },
  (t) => [
    uniqueIndex("alliance_requests_pending_idx")
      .on(t.allianceId, t.playerId, t.kind)
      .where(sql`${t.status} = 'pending'`),
    index("alliance_requests_alliance_idx").on(t.allianceId, t.kind, t.status),
    index("alliance_requests_player_idx").on(t.playerId, t.status),
  ],
);

export const allianceRanks = pgTable(
  "alliance_ranks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    rank: allianceRankEnum("rank").notNull(),
    name: varchar("name", { length: 32 }).notNull(),
    level: integer("level").notNull(),
    isOffice: boolean("is_office").default(false).notNull(),
    canInvite: boolean("can_invite").default(false).notNull(),
    canKick: boolean("can_kick").default(false).notNull(),
    canPromote: boolean("can_promote").default(false).notNull(),
    canEditSettings: boolean("can_edit_settings").default(false).notNull(),
    canManageDiplomacy: boolean("can_manage_diplomacy")
      .default(false)
      .notNull(),
    canBuild: boolean("can_build").default(false).notNull(),
  },
  (t) => [uniqueIndex("alliance_ranks_rank_idx").on(t.rank)],
);

export const allianceBuildingTypeEnum = pgEnum("alliance_building_type", [
  "flag",
]);

export const allianceBuildingStatusEnum = pgEnum("alliance_building_status", [
  "constructing",
  "built",
]);

export const allianceBuildings = pgTable(
  "alliance_buildings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    allianceId: uuid("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    type: allianceBuildingTypeEnum("type").notNull(),
    status: allianceBuildingStatusEnum("status")
      .default("constructing")
      .notNull(),
    mapX: integer("map_x").notNull(),
    mapY: integer("map_y").notNull(),
    radius: real("radius").default(1.0).notNull(),
    placedByPlayerId: uuid("placed_by_player_id").references(() => players.id, {
      onDelete: "set null",
    }),
    workRequired: real("work_required").notNull(),
    workDone: real("work_done").default(0).notNull(),
    workAccruedAt: timestamp("work_accrued_at").defaultNow().notNull(),
    garrisonTroops: integer("garrison_troops").default(0).notNull(),
    garrisonMarches: integer("garrison_marches").default(0).notNull(),
    completesAt: timestamp("completes_at"),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
    version: integer("version").default(0).notNull(),
  },
  (t) => [
    uniqueIndex("alliance_buildings_coords_idx").on(t.mapX, t.mapY),
    index("alliance_buildings_alliance_idx").on(t.allianceId),
    index("alliance_buildings_status_idx").on(t.status),
    index("alliance_buildings_completes_idx").on(t.completesAt),
  ],
);

export const heraldryOptions = pgTable(
  "heraldry_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: varchar("key", { length: 64 }).notNull(),
    name: varchar("name", { length: 64 }).notNull(),
    layer: heraldryLayerEnum("layer").notNull(),
    spriteKey: varchar("sprite_key", { length: 255 }).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("heraldry_options_key_idx").on(t.key),
    index("heraldry_options_layer_idx").on(t.layer, t.sortOrder),
  ],
);

export const troopStats = pgTable("troop_stats", {
  id: uuid("id").primaryKey().defaultRandom(),
  health: integer("health").notNull(),
  attack: integer("attack").notNull(),
  defense: integer("defense").notNull(),
  attackRange: integer("attack_range").default(1).notNull(),
  load: integer("load").notNull(),
  speed: real("speed").notNull(),
  power: integer("power").default(1).notNull(),
  hitChance: real("hit_chance").notNull().default(1.0),
  evasionChance: real("evasion_chance").notNull().default(0.0),
  blockChance: real("block_chance").notNull().default(0.0),
  critChance: real("crit_chance").notNull().default(0.0),
  critDamage: real("crit_damage").notNull().default(1.5),

  woodCost: integer("wood_cost").notNull(),
  stoneCost: integer("stone_cost").notNull(),
  goldCost: integer("gold_cost").notNull(),
  foodCost: integer("food_cost").notNull(),
  trainingSeconds: integer("training_seconds").notNull(),

  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const troops = pgTable(
  "troops",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 64 }).notNull(),
    faction: factionEnum("faction").notNull(),
    type: troopTypeEnum("type").notNull(),
    iconKey: varchar("icon_key", { length: 255 }).notNull().default(""),
    fullImageKey: varchar("full_image_key", { length: 255 })
      .notNull()
      .default(""),
    tier: integer("tier").default(1).notNull(),
    troopStatsId: uuid("troop_stats_id")
      .notNull()
      .references(() => troopStats.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("troops_faction_type_tier_idx").on(t.faction, t.type, t.tier),
    uniqueIndex("troops_troop_stats_id_idx").on(t.troopStatsId),
  ],
);

export const kingdomTroops = pgTable(
  "kingdom_troops",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kingdomId: uuid("kingdom_id")
      .notNull()
      .references(() => kingdoms.id, { onDelete: "cascade" }),
    troopId: uuid("troop_id")
      .notNull()
      .references(() => troops.id, { onDelete: "cascade" }),
    count: integer("count").default(0).notNull(),
    woundedCount: integer("wounded_count").default(0).notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("kingdom_troops_kingdom_idx").on(t.kingdomId),
    uniqueIndex("kingdom_troops_kingdom_troop_idx").on(t.kingdomId, t.troopId),
  ],
);

export const commanders = pgTable("commanders", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 64 }).notNull(),
  title: varchar("title", { length: 64 }),
  type: troopTypeEnum("type").array().notNull(),
  hexIconKey: varchar("hex_icon_key", { length: 255 }).notNull(),
  hexLockedKey: varchar("hex_locked_key", { length: 255 }).notNull(),
  backgroundIllustrationKey: varchar("background_illustration_key", {
    length: 255,
  }).notNull(),
  marchIconKey: varchar("march_icon_key", { length: 255 }).notNull(),
  marchConfirmKey: varchar("march_confirm_key", { length: 255 }).notNull(),
  selectionCardKey: varchar("selection_card_key", { length: 255 }).notNull(),
  specializations: commanderSpecializationEnum("specializations")
    .array()
    .notNull(),
  rarity: rarityEnum("rarity").default("common").notNull(),
  strength: integer("strength").notNull(),
  dexterity: integer("dexterity").notNull(),
  agility: integer("agility").notNull(),
  intelligence: integer("intelligence").notNull(),
  siege: integer("siege").notNull(),
  leadership: integer("leadership").notNull(),
  hitChance: real("hit_chance").notNull().default(0.0),
  evasionChance: real("evasion_chance").notNull().default(0.0),
  blockChance: real("block_chance").notNull().default(0.0),
  critChance: real("crit_chance").notNull().default(0.0),
  critDamage: real("crit_damage").notNull().default(0.0),

  marchSpeedMultiplier: real("march_speed_multiplier").notNull().default(1.0),
  medalItemId: uuid("medal_item_id").references(() => items.id, {
    onDelete: "set null",
  }),

  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const kingdomCommanders = pgTable(
  "kingdom_commanders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    level: integer("level").default(1).notNull(),
    rank: integer("rank").default(1).notNull(),
    experience: integer("experience").default(0).notNull(),
    marchIconKey: varchar("march_icon_key", { length: 255 }).notNull(),
    starCount: integer("star_count").default(0).notNull(),

    kingdomId: uuid("kingdom_id")
      .notNull()
      .references(() => kingdoms.id, { onDelete: "cascade" }),
    commanderId: uuid("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
  },
  (t) => [
    uniqueIndex("kingdom_commanders_kingdom_commander_idx").on(
      t.kingdomId,
      t.commanderId,
    ),
  ],
);

export const skills = pgTable("skills", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 64 }).notNull(),
  description: text("description"),
  type: skillTypeEnum("type").notNull(),
  rageRequirement: integer("rage_requirement").notNull().default(0),
  defaultAnimationKey: varchar("default_animation_key", { length: 255 }),
  targetType: skillTargetTypeEnum("target_type").notNull().default("single"),
  iconKey: varchar("icon_key", { length: 255 }).notNull(),
  descriptionTemplate: text("description_template").notNull(),
  isNativePrimary: boolean("is_native_primary").default(false).notNull(),
  isNativeSecondary: boolean("is_native_secondary").default(false).notNull(),

  effects: jsonb("effects").$type<SkillEffect[]>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const troopSkills = pgTable("troop_skills", {
  id: uuid("id").primaryKey().defaultRandom(),
  troopId: uuid("troop_id")
    .notNull()
    .references(() => troops.id, { onDelete: "cascade" }),
  skillId: uuid("skill_id")
    .notNull()
    .references(() => skills.id, { onDelete: "cascade" }),
});

export const kingdomTroopSkills = pgTable("kingdom_troop_skills", {
  id: uuid("id").primaryKey().defaultRandom(),
  kingdomId: uuid("kingdom_id")
    .notNull()
    .references(() => kingdoms.id, { onDelete: "cascade" }),
  troopSkillId: uuid("troop_skill_id")
    .notNull()
    .references(() => troopSkills.id),
  customAnimationKey: varchar("custom_animation_key", { length: 255 }),
  slotNumber: integer("slot_number").notNull(),
});

export const commanderSkillSlotEnum = pgEnum("kingdom_commander_skill_slot", [
  "native",
  "secondary",
  "custom",
]);

export const commanderSkills = pgTable("commander_skills", {
  id: uuid("id").primaryKey().defaultRandom(),
  commanderId: uuid("commander_id")
    .notNull()
    .references(() => commanders.id, { onDelete: "cascade" }),
  skillId: uuid("skill_id")
    .notNull()
    .references(() => skills.id, { onDelete: "cascade" }),
  slotType: commanderSkillSlotEnum("slot_type").notNull(),
});

export const kingdomCommanderSkills = pgTable(
  "kingdom_commander_skills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kingdomCommanderId: uuid("kingdom_commander_id")
      .notNull()
      .references(() => kingdomCommanders.id, { onDelete: "cascade" }),
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id),
    slotType: commanderSkillSlotEnum("slot_type").notNull(),
    slotNumber: integer("slot_number").notNull(),
    level: integer("level").default(1).notNull(),
    customAnimationKey: varchar("custom_animation_key", { length: 255 }),
  },
  (t) => [
    uniqueIndex("kingdom_commander_skills_slot_idx").on(
      t.kingdomCommanderId,
      t.slotType,
      t.slotNumber,
    ),
    uniqueIndex("kingdom_commander_skills_skill_idx").on(
      t.kingdomCommanderId,
      t.skillId,
    ),
  ],
);

export const talentTrees = pgTable("talent_trees", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 64 }).notNull().unique(),
  specialization: commanderSpecializationEnum("specialization")
    .notNull()
    .unique(),
  iconKey: varchar("icon_key", { length: 255 }).notNull(),
});

export const talents = pgTable(
  "talents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    treeId: uuid("tree_id")
      .notNull()
      .references(() => talentTrees.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 64 }).notNull(),
    iconKey: varchar("icon_key", { length: 255 }).notNull(),
    descriptionTemplate: text("description_template").notNull(),
    maxRank: integer("max_rank").notNull().default(5),
    gridRow: integer("grid_row").notNull(),
    gridColumn: integer("grid_column").notNull(),
    requiresTalentId: uuid("requires_talent_id").references(
      (): AnyPgColumn => talents.id,
    ),
    requiresPointsInTree: integer("requires_points_in_tree")
      .notNull()
      .default(0),
    effects: jsonb("effects").$type<SkillEffect[]>().notNull(),
    grantsSkillId: uuid("grants_skill_id").references(() => skills.id),
  },
  (t) => [
    uniqueIndex("talents_tree_cell_idx").on(t.treeId, t.gridRow, t.gridColumn),
    check("talents_max_rank_positive", sql`${t.maxRank} > 0`),
  ],
);

export const commanderTalentTrees = pgTable(
  "commander_talent_trees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    commanderId: uuid("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    treeId: uuid("tree_id")
      .notNull()
      .references(() => talentTrees.id, { onDelete: "cascade" }),
    displayOrder: integer("display_order").notNull(),
  },
  (t) => [
    uniqueIndex("commander_talent_trees_unique_idx").on(
      t.commanderId,
      t.treeId,
    ),
  ],
);

export const kingdomCommanderTalents = pgTable(
  "kingdom_commander_talents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kingdomCommanderId: uuid("kingdom_commander_id")
      .notNull()
      .references(() => kingdomCommanders.id, { onDelete: "cascade" }),
    talentId: uuid("talent_id")
      .notNull()
      .references(() => talents.id, { onDelete: "cascade" }),
    rank: integer("rank").notNull().default(1),
  },
  (t) => [
    uniqueIndex("kingdom_commander_talents_unique_idx").on(
      t.kingdomCommanderId,
      t.talentId,
    ),
    check("kingdom_commander_talents_rank_positive", sql`${t.rank} > 0`),
  ],
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: varchar("key", { length: 64 }).notNull(),
    name: varchar("name", { length: 64 }).notNull(),
    description: text("description"),
    iconKey: varchar("icon_key", { length: 255 }).notNull(),

    type: itemTypeEnum("type").notNull(),
    equipmentSlot: equipmentSlotEnum("equipment_slot"),
    rarity: rarityEnum("rarity").default("common").notNull(),
    stackSize: integer("stack_size").default(1).notNull(),
    value: integer("value").default(0).notNull(),
    requiredLevel: integer("required_level").default(1).notNull(),
    attributes: jsonb("attributes")
      .$type<GearAttributes>()
      .default({})
      .notNull(),
    equipEffects: jsonb("equip_effects")
      .$type<SkillEffect[]>()
      .default([])
      .notNull(),

    effect: jsonb("effect").$type<{
      kind: string;
      [key: string]: unknown;
    }>(),

    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("items_key_idx").on(t.key),
    index("items_type_idx").on(t.type),
  ],
);

export const kingdomInventory = pgTable(
  "kingdom_inventory",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kingdomId: uuid("kingdom_id")
      .notNull()
      .references(() => kingdoms.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    quantity: integer("quantity").default(0).notNull(),

    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("kingdom_inventory_kingdom_idx").on(t.kingdomId),
    uniqueIndex("kingdom_inventory_kingdom_item_idx").on(t.kingdomId, t.itemId),
  ],
);

export const craftingJobs = pgTable(
  "crafting_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kingdomId: uuid("kingdom_id")
      .notNull()
      .references(() => kingdoms.id, { onDelete: "cascade" }),
    recipeKey: varchar("recipe_key", { length: 64 }).notNull(),
    times: integer("times").notNull(),
    outputItemId: uuid("output_item_id")
      .notNull()
      .references(() => items.id, { onDelete: "restrict" }),
    outputQuantity: integer("output_quantity").notNull(),
    inputs: jsonb("inputs")
      .$type<{ itemId: string; quantity: number }[]>()
      .notNull(),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    finishesAt: timestamp("finishes_at").notNull(),
  },
  (t) => [
    uniqueIndex("crafting_jobs_kingdom_idx").on(t.kingdomId),
    index("crafting_jobs_finish_idx").on(t.finishesAt),
  ],
);

export const kingdomCommanderEquipment = pgTable(
  "kingdom_commander_equipment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kingdomCommanderId: uuid("kingdom_commander_id")
      .notNull()
      .references(() => kingdomCommanders.id, { onDelete: "cascade" }),
    slot: equipmentSlotEnum("slot").notNull(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "restrict" }),
    quantity: integer("quantity").default(1).notNull(),
    equippedAt: timestamp("equipped_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("kingdom_commander_equipment_slot_idx").on(
      t.kingdomCommanderId,
      t.slot,
    ),
  ],
);

export const itemUseRequests = pgTable("item_use_requests", {
  id: uuid("id").primaryKey(),
  kingdomId: uuid("kingdom_id")
    .notNull()
    .references(() => kingdoms.id, { onDelete: "cascade" }),
  result: jsonb("result").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const marches = pgTable(
  "marches",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    attackerKingdomId: uuid("attacker_kingdom_id")
      .notNull()
      .references(() => kingdoms.id),

    targetKingdomId: uuid("target_kingdom_id").references(() => kingdoms.id),
    targetNpcId: uuid("target_npc_id").references(() => npcs.id),
    targetNodeId: uuid("target_node_id").references(
      (): AnyPgColumn => nodes.id,
      {
        onDelete: "set null",
      },
    ),
    followMarchId: uuid("follow_march_id").references((): any => marches.id, {
      onDelete: "set null",
    }),
    targetAllianceBuildingId: uuid("target_alliance_building_id").references(
      () => allianceBuildings.id,
      { onDelete: "set null" },
    ),

    commander: uuid("commander_id").references(() => commanders.id),
    lieutenant: uuid("lieutenant_id").references(() => commanders.id),

    type: marchTypeEnum("type").default("attack").notNull(),
    status: marchStatusEnum("status").default("marching").notNull(),
    stance: marchStanceEnum("stance").default("normal").notNull(),
    formation: varchar("formation", { length: 32 }).default("none").notNull(),
    formationPhase: varchar("formation_phase", { length: 16 })
      .default("none")
      .notNull(),
    formationPhaseEndsAt: timestamp("formation_phase_ends_at"),
    formationFacing: real("formation_facing").default(0).notNull(),
    siegeStatus: siegeStatusEnum("siege_status").default("none").notNull(),
    startX: real("start_x").notNull(),
    startY: real("start_y").notNull(),
    endX: real("end_x").notNull(),
    endY: real("end_y").notNull(),

    pathPoints: text("path_points"),

    speedUnitsPerSecond: real("speed_units_per_second").default(2.0).notNull(),
    standingSpeedPercent: real("standing_speed_percent").default(0).notNull(),
    paceMultiplier: real("pace_multiplier").default(1).notNull(),
    pacedLegDepartedAt: timestamp("paced_leg_departed_at"),
    momentum: jsonb("momentum").$type<MarchMomentum>(),
    standoffRadius: real("standoff_radius").default(1.0).notNull(),
    holdRange: real("hold_range").default(0).notNull(),
    departedAt: timestamp("departed_at").defaultNow().notNull(),
    arrivesAt: timestamp("arrives_at").notNull(),
    returnsAt: timestamp("returns_at"),

    gatherStartedAt: timestamp("gather_started_at"),
    gatherEndsAt: timestamp("gather_ends_at"),
    gatherRatePerHour: real("gather_rate_per_hour"),
    gatherTarget: integer("gather_target"),
    cargoResource: varchar("cargo_resource", { length: 16 }),
    cargoAmount: integer("cargo_amount").default(0).notNull(),
    cargoMaterials: jsonb("cargo_materials")
      .$type<Record<string, number>>()
      .default({})
      .notNull(),

    siegeExpiresAt: timestamp("siege_expires_at"),

    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("marches_attacker_idx").on(t.attackerKingdomId),
    index("marches_target_idx").on(t.targetKingdomId),
    index("marches_target_npc_idx").on(t.targetNpcId),
    index("marches_arrives_idx").on(t.arrivesAt),
    index("marches_status_idx").on(t.status),
    index("marches_follow_idx").on(t.followMarchId),
    index("marches_target_node_idx").on(t.targetNodeId),
    index("marches_target_alliance_building_idx").on(
      t.targetAllianceBuildingId,
    ),
    uniqueIndex("marches_live_commander_idx")
      .on(t.attackerKingdomId, t.commander)
      .where(sql`${t.status} <> 'arrived' AND ${t.commander} IS NOT NULL`),
    uniqueIndex("marches_live_lieutenant_idx")
      .on(t.attackerKingdomId, t.lieutenant)
      .where(sql`${t.status} <> 'arrived' AND ${t.lieutenant} IS NOT NULL`),
    check(
      "marches_target_exclusive",
      sql`(${t.targetKingdomId} IS NULL OR ${t.targetNpcId} IS NULL)
        AND (${t.targetKingdomId} IS NULL OR ${t.targetNodeId} IS NULL)
        AND (${t.targetNpcId} IS NULL OR ${t.targetNodeId} IS NULL)
        AND (${t.targetAllianceBuildingId} IS NULL OR (${t.targetKingdomId} IS NULL AND ${t.targetNpcId} IS NULL AND ${t.targetNodeId} IS NULL))`,
    ),
  ],
);

export const marchTroops = pgTable(
  "march_troops",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    marchId: uuid("march_id")
      .notNull()
      .references(() => marches.id, { onDelete: "cascade" }),
    troopId: uuid("troop_id")
      .notNull()
      .references(() => troops.id, { onDelete: "cascade" }),
    count: integer("count").default(0).notNull(),
    woundedCount: integer("wounded_count").default(0).notNull(),
  },
  (t) => [
    index("march_troops_march_idx").on(t.marchId),
    uniqueIndex("march_troops_march_troop_idx").on(t.marchId, t.troopId),
  ],
);

export const trainingQueues = pgTable(
  "training_queues",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kingdomId: uuid("kingdom_id")
      .notNull()
      .references(() => kingdoms.id, { onDelete: "cascade" }),
    troopType: troopTypeEnum("troop_type").notNull(),
    count: integer("count").notNull(),
    isCompleted: boolean("is_completed").default(false).notNull(),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    finishesAt: timestamp("finishes_at").notNull(),
  },
  (t) => [
    index("training_kingdom_idx").on(t.kingdomId),
    index("training_finish_idx").on(t.finishesAt),
  ],
);

export const npcDefinitions = pgTable(
  "npc_definitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: varchar("key", { length: 64 }).notNull(),
    name: varchar("name", { length: 64 }).notNull(),
    description: text("description"),
    portraitKey: varchar("portrait_key", { length: 255 }).notNull(),
    prefabKey: varchar("prefab_key", { length: 255 }).notNull(),

    type: npcTypeEnum("type").notNull(),
    classification: npcClassificationEnum("classification")
      .default("normal")
      .notNull(),
    level: integer("level").default(1).notNull(),

    spawnWeight: integer("spawn_weight").default(100).notNull(),
    tierMin: integer("tier_min").default(1).notNull(),
    tierMax: integer("tier_max").default(1).notNull(),

    lootMultiplier: real("loot_multiplier").default(1.0).notNull(),

    standoffRadius: real("standoff_radius").default(1.0).notNull(),

    invulnerable: boolean("invulnerable").default(false).notNull(),
    harmless: boolean("harmless").default(false).notNull(),
    roams: boolean("roams").default(false).notNull(),
    roamRadius: integer("roam_radius").default(4).notNull(),
    roamSpeed: real("roam_speed").default(0.6).notNull(),

    enabled: boolean("enabled").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("npc_definitions_key_idx").on(t.key),
    index("npc_definitions_type_idx").on(t.type),
    index("npc_definitions_classification_idx").on(t.classification),
    index("npc_definitions_enabled_idx").on(t.enabled),
  ],
);

export const npcDefinitionTroops = pgTable(
  "npc_definition_troops",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    npcDefinitionId: uuid("npc_definition_id")
      .notNull()
      .references(() => npcDefinitions.id, { onDelete: "cascade" }),
    troopId: uuid("troop_id")
      .notNull()
      .references(() => troops.id),
    count: integer("count").notNull(),
  },
  (t) => [
    index("npc_def_troops_definition_idx").on(t.npcDefinitionId),
    uniqueIndex("npc_def_troops_definition_troop_idx").on(
      t.npcDefinitionId,
      t.troopId,
    ),
  ],
);

export const npcSpawnRegions = pgTable("npc_spawn_regions", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 64 }).notNull(),
  minX: integer("min_x").notNull(),
  minY: integer("min_y").notNull(),
  maxX: integer("max_x").notNull(),
  maxY: integer("max_y").notNull(),
  targetDensity: integer("target_density").notNull(),
  tierMin: integer("tier_min").notNull(),
  tierMax: integer("tier_max").notNull(),
  lastSpawnTickAt: timestamp("last_spawn_tick_at").defaultNow().notNull(),
});

export const npcs = pgTable(
  "npcs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: npcTypeEnum("type").notNull(),
    tier: integer("tier").notNull(),
    status: npcStatusEnum("status").default("idle").notNull(),

    spawnRegionId: uuid("spawn_region_id")
      .notNull()
      .references(() => npcSpawnRegions.id, { onDelete: "cascade" }),

    npcDefinitionId: uuid("npc_definition_id")
      .notNull()
      .references(() => npcDefinitions.id),

    mapX: integer("map_x").notNull(),
    mapY: integer("map_y").notNull(),
    homeX: integer("home_x").notNull(),
    homeY: integer("home_y").notNull(),
    inTransitUntil: timestamp("returning_until"),

    standoffRadius: real("standoff_radius").default(1.0).notNull(),

    lootSeed: bigint("loot_seed", { mode: "number" }).notNull(),
    version: integer("version").default(0).notNull(),

    spawnedAt: timestamp("spawned_at").defaultNow().notNull(),
    defeatedAt: timestamp("defeated_at"),
  },
  (t) => [
    uniqueIndex("npcs_coords_idx").on(t.mapX, t.mapY),
    index("npcs_status_idx").on(t.status),
    index("npcs_region_idx").on(t.spawnRegionId),
    index("npcs_region_status_idx").on(t.spawnRegionId, t.status),
    index("npcs_definition_idx").on(t.npcDefinitionId),
  ],
);

export const nodeDefinitions = pgTable(
  "node_definitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: varchar("key", { length: 64 }).notNull(),
    name: varchar("name", { length: 64 }).notNull(),
    description: text("description"),
    modelKey: varchar("model_key", { length: 255 }).notNull(),

    category: nodeCategoryEnum("category").notNull(),
    subtype: varchar("subtype", { length: 32 }).notNull(),

    spawnWeight: integer("spawn_weight").default(100).notNull(),
    tierMin: integer("tier_min").default(1).notNull(),
    tierMax: integer("tier_max").default(1).notNull(),

    radius: real("radius").default(1.0).notNull(),

    data: jsonb("data").$type<Record<string, unknown>>().default({}).notNull(),

    enabled: boolean("enabled").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("node_definitions_key_idx").on(t.key),
    index("node_definitions_category_idx").on(t.category),
    index("node_definitions_category_subtype_idx").on(t.category, t.subtype),
    index("node_definitions_enabled_idx").on(t.enabled),
  ],
);

export const nodeSpawnRegions = pgTable(
  "node_spawn_regions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 64 }).notNull(),
    category: nodeCategoryEnum("category").notNull(),
    minX: integer("min_x").notNull(),
    minY: integer("min_y").notNull(),
    maxX: integer("max_x").notNull(),
    maxY: integer("max_y").notNull(),
    targetDensity: integer("target_density").notNull(),
    tierMin: integer("tier_min").notNull(),
    tierMax: integer("tier_max").notNull(),
    lastSpawnTickAt: timestamp("last_spawn_tick_at").defaultNow().notNull(),
  },
  (t) => [index("node_spawn_regions_category_idx").on(t.category)],
);

export const nodes = pgTable(
  "nodes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    category: nodeCategoryEnum("category").notNull(),
    subtype: varchar("subtype", { length: 32 }).notNull(),
    tier: integer("tier").notNull(),
    status: nodeStatusEnum("status").default("active").notNull(),

    spawnRegionId: uuid("spawn_region_id")
      .notNull()
      .references(() => nodeSpawnRegions.id, { onDelete: "cascade" }),

    nodeDefinitionId: uuid("node_definition_id")
      .notNull()
      .references(() => nodeDefinitions.id),

    occupiedByMarchId: uuid("occupied_by_march_id").references(
      () => marches.id,
      { onDelete: "set null" },
    ),

    mapX: integer("map_x").notNull(),
    mapY: integer("map_y").notNull(),

    radius: real("radius").default(1.0).notNull(),

    data: jsonb("data").$type<Record<string, unknown>>().default({}).notNull(),

    version: integer("version").default(0).notNull(),

    spawnedAt: timestamp("spawned_at").defaultNow().notNull(),
    expiresAt: timestamp("expires_at"),
    depletedAt: timestamp("depleted_at"),
  },
  (t) => [
    uniqueIndex("nodes_coords_idx").on(t.mapX, t.mapY),
    index("nodes_category_idx").on(t.category),
    index("nodes_status_idx").on(t.status),
    index("nodes_region_idx").on(t.spawnRegionId),
    index("nodes_region_status_idx").on(t.spawnRegionId, t.status),
    index("nodes_definition_idx").on(t.nodeDefinitionId),
    index("nodes_expires_idx").on(t.expiresAt),
    index("nodes_occupied_idx").on(t.occupiedByMarchId),
  ],
);

export const Message = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    senderId: uuid("sender_id")
      .notNull()
      .references(() => players.id),
    sentToChannel: messageChannelEnum("sent_to_channel").notNull(),
    sentToId: uuid("sent_to_id").references(() => players.id),
    sentToAllianceId: uuid("sent_to_alliance_id").references(
      () => alliances.id,
    ),
    content: text("content").notNull(),
    sourceLang: varchar("source_lang", { length: 8 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),

    flaggedAt: timestamp("flagged_at"),
    flaggedBy: uuid("flagged_by").references(() => players.id),
    deletedAt: timestamp("deleted_at"),
    deletedBy: uuid("deleted_by").references(() => players.id),

    replyToId: uuid("reply_to_id").references((): AnyPgColumn => Message.id),

    ipHash: varchar("ip_hash", { length: 64 }),
    isSystemMessage: boolean("is_system_message").default(false).notNull(),
  },
  (t) => [
    index("messages_channel_created_idx").on(t.sentToChannel, t.createdAt),
    index("messages_alliance_created_idx").on(t.sentToAllianceId, t.createdAt),
    index("messages_dm_created_idx").on(t.senderId, t.sentToId, t.createdAt),
  ],
);

export const mail = pgTable(
  "mail",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    category: mailCategoryEnum("category").default("system").notNull(),

    senderId: uuid("sender_id").references(() => players.id),
    senderName: varchar("sender_name", { length: 64 }),

    recipientKingdomId: uuid("recipient_kingdom_id")
      .notNull()
      .references(() => kingdoms.id, { onDelete: "cascade" }),

    title: varchar("title", { length: 255 }),
    body: text("body"),
    isFavorite: boolean("is_favorite").default(false).notNull(),

    payload: jsonb("payload").$type<{
      kind: string;
      [key: string]: unknown;
    }>(),

    readAt: timestamp("read_at"),
    claimedAt: timestamp("claimed_at"),
    hasAttachments: boolean("has_attachments").default(false).notNull(),

    flaggedAt: timestamp("flagged_at"),
    flaggedBy: uuid("flagged_by").references(() => players.id),

    deletedAt: timestamp("deleted_at"),
    expiresAt: timestamp("expires_at"),

    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("mail_recipient_idx").on(t.recipientKingdomId, t.createdAt),
    index("mail_recipient_category_idx").on(t.recipientKingdomId, t.category),
    index("mail_expires_idx").on(t.expiresAt),
  ],
);

export const mailAttachments = pgTable(
  "mail_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mailId: uuid("mail_id")
      .notNull()
      .references(() => mail.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id),
    quantity: integer("quantity").default(1).notNull(),
  },
  (t) => [
    index("mail_attachments_mail_idx").on(t.mailId),
    check("mail_attachments_quantity_check", sql`${t.quantity} > 0`),
  ],
);

export const playersRelations = relations(players, ({ one }) => ({
  kingdom: one(kingdoms, {
    fields: [players.id],
    references: [kingdoms.playerId],
  }),
  allianceMember: one(allianceMembers, {
    fields: [players.id],
    references: [allianceMembers.playerId],
  }),
}));

export const commanderRelations = relations(commanders, ({ one, many }) => ({
  skills: many(commanderSkills),
  talentTrees: many(commanderTalentTrees),
}));

export const talentTreesRelations = relations(talentTrees, ({ many }) => ({
  talents: many(talents),
  commanders: many(commanderTalentTrees),
}));

export const talentsRelations = relations(talents, ({ one, many }) => ({
  tree: one(talentTrees, {
    fields: [talents.treeId],
    references: [talentTrees.id],
  }),
  requires: one(talents, {
    fields: [talents.requiresTalentId],
    references: [talents.id],
    relationName: "talentPrerequisite",
  }),
  grantsSkill: one(skills, {
    fields: [talents.grantsSkillId],
    references: [skills.id],
  }),
  invested: many(kingdomCommanderTalents),
}));

export const commanderTalentTreesRelations = relations(
  commanderTalentTrees,
  ({ one }) => ({
    commander: one(commanders, {
      fields: [commanderTalentTrees.commanderId],
      references: [commanders.id],
    }),
    tree: one(talentTrees, {
      fields: [commanderTalentTrees.treeId],
      references: [talentTrees.id],
    }),
  }),
);

export const kingdomCommanderTalentsRelations = relations(
  kingdomCommanderTalents,
  ({ one }) => ({
    kingdomCommander: one(kingdomCommanders, {
      fields: [kingdomCommanderTalents.kingdomCommanderId],
      references: [kingdomCommanders.id],
    }),
    talent: one(talents, {
      fields: [kingdomCommanderTalents.talentId],
      references: [talents.id],
    }),
  }),
);

export const kingdomsRelations = relations(kingdoms, ({ one, many }) => ({
  player: one(players, {
    fields: [kingdoms.playerId],
    references: [players.id],
  }),
  buildings: many(buildings),
  kingdomTroops: many(kingdomTroops),
  inventory: many(kingdomInventory),
  outgoingMarches: many(marches, { relationName: "attacker" }),
  kingdomStats: one(kingdomStats, {
    fields: [kingdoms.id],
    references: [kingdomStats.kingdomId],
  }),
  incomingMarches: many(marches, { relationName: "target" }),
}));

export const buildingsRelations = relations(buildings, ({ one }) => ({
  kingdom: one(kingdoms, {
    fields: [buildings.kingdomId],
    references: [kingdoms.id],
  }),
}));

export const kingdomCommanderEquipmentRelations = relations(
  kingdomCommanderEquipment,
  ({ one }) => ({
    kingdomCommander: one(kingdomCommanders, {
      fields: [kingdomCommanderEquipment.kingdomCommanderId],
      references: [kingdomCommanders.id],
    }),
    item: one(items, {
      fields: [kingdomCommanderEquipment.itemId],
      references: [items.id],
    }),
  }),
);

export const kingdomInventoryRelations = relations(
  kingdomInventory,
  ({ one }) => ({
    kingdom: one(kingdoms, {
      fields: [kingdomInventory.kingdomId],
      references: [kingdoms.id],
    }),
    item: one(items, {
      fields: [kingdomInventory.itemId],
      references: [items.id],
    }),
  }),
);

export const marchesRelations = relations(marches, ({ one, many }) => ({
  attackerKingdom: one(kingdoms, {
    fields: [marches.attackerKingdomId],
    references: [kingdoms.id],
    relationName: "attacker",
  }),
  targetKingdom: one(kingdoms, {
    fields: [marches.targetKingdomId],
    references: [kingdoms.id],
    relationName: "target",
  }),
  commander: one(commanders, {
    fields: [marches.commander],
    references: [commanders.id],
    relationName: "commander",
  }),
  lieutenant: one(commanders, {
    fields: [marches.lieutenant],
    references: [commanders.id],
    relationName: "lieutenant",
  }),
  targetAllianceBuilding: one(allianceBuildings, {
    fields: [marches.targetAllianceBuildingId],
    references: [allianceBuildings.id],
  }),
  troops: many(marchTroops),
}));

export const allianceBuildingsRelations = relations(
  allianceBuildings,
  ({ one, many }) => ({
    alliance: one(alliances, {
      fields: [allianceBuildings.allianceId],
      references: [alliances.id],
    }),
    garrison: many(marches),
  }),
);

export const marchTroopsRelations = relations(marchTroops, ({ one }) => ({
  march: one(marches, {
    fields: [marchTroops.marchId],
    references: [marches.id],
  }),
  troop: one(troops, {
    fields: [marchTroops.troopId],
    references: [troops.id],
  }),
}));

export const alliancesRelations = relations(alliances, ({ many }) => ({
  members: many(allianceMembers),
  buildings: many(allianceBuildings),
}));

export const allianceMembersRelations = relations(
  allianceMembers,
  ({ one }) => ({
    alliance: one(alliances, {
      fields: [allianceMembers.allianceId],
      references: [alliances.id],
    }),
    player: one(players, {
      fields: [allianceMembers.playerId],
      references: [players.id],
    }),
  }),
);

export const troopStatsRelations = relations(troopStats, ({ one }) => ({
  troop: one(troops, {
    fields: [troopStats.id],
    references: [troops.troopStatsId],
  }),
}));

export const troopsRelations = relations(troops, ({ one, many }) => ({
  stats: one(troopStats, {
    fields: [troops.troopStatsId],
    references: [troopStats.id],
  }),
  kingdomTroops: many(kingdomTroops),
  npcDefinitionTroops: many(npcDefinitionTroops),
  marchTroops: many(marchTroops),
  skills: many(troopSkills),
}));

export const kingdomTroopsRelations = relations(
  kingdomTroops,
  ({ one, many }) => ({
    kingdom: one(kingdoms, {
      fields: [kingdomTroops.kingdomId],
      references: [kingdoms.id],
    }),
    troop: one(troops, {
      fields: [kingdomTroops.troopId],
      references: [troops.id],
    }),
    skills: many(kingdomTroopSkills),
  }),
);

export const trainingQueuesRelations = relations(trainingQueues, ({ one }) => ({
  kingdom: one(kingdoms, {
    fields: [trainingQueues.kingdomId],
    references: [kingdoms.id],
  }),
}));

export const npcSpawnRegionsRelations = relations(
  npcSpawnRegions,
  ({ many }) => ({
    npcs: many(npcs),
  }),
);

export const npcsRelations = relations(npcs, ({ one }) => ({
  spawnRegion: one(npcSpawnRegions, {
    fields: [npcs.spawnRegionId],
    references: [npcSpawnRegions.id],
  }),
  definition: one(npcDefinitions, {
    fields: [npcs.npcDefinitionId],
    references: [npcDefinitions.id],
  }),
}));

export const npcDefinitionsRelations = relations(
  npcDefinitions,
  ({ many }) => ({
    instances: many(npcs),
    troops: many(npcDefinitionTroops),
  }),
);

export const npcDefinitionTroopsRelations = relations(
  npcDefinitionTroops,
  ({ one }) => ({
    definition: one(npcDefinitions, {
      fields: [npcDefinitionTroops.npcDefinitionId],
      references: [npcDefinitions.id],
    }),
    troop: one(troops, {
      fields: [npcDefinitionTroops.troopId],
      references: [troops.id],
    }),
  }),
);

export const nodeSpawnRegionsRelations = relations(
  nodeSpawnRegions,
  ({ many }) => ({
    nodes: many(nodes),
  }),
);

export const nodesRelations = relations(nodes, ({ one }) => ({
  spawnRegion: one(nodeSpawnRegions, {
    fields: [nodes.spawnRegionId],
    references: [nodeSpawnRegions.id],
  }),
  definition: one(nodeDefinitions, {
    fields: [nodes.nodeDefinitionId],
    references: [nodeDefinitions.id],
  }),
  occupiedByMarch: one(marches, {
    fields: [nodes.occupiedByMarchId],
    references: [marches.id],
  }),
}));

export const nodeDefinitionsRelations = relations(
  nodeDefinitions,
  ({ many }) => ({
    instances: many(nodes),
  }),
);

export const mailRelations = relations(mail, ({ one, many }) => ({
  sender: one(players, {
    fields: [mail.senderId],
    references: [players.id],
    relationName: "mailSender",
  }),
  recipient: one(kingdoms, {
    fields: [mail.recipientKingdomId],
    references: [kingdoms.id],
    relationName: "mailRecipient",
  }),
  attachments: many(mailAttachments),
}));

export const mailAttachmentsRelations = relations(
  mailAttachments,
  ({ one }) => ({
    mail: one(mail, {
      fields: [mailAttachments.mailId],
      references: [mail.id],
    }),
    item: one(items, {
      fields: [mailAttachments.itemId],
      references: [items.id],
    }),
  }),
);

export const battlefields = pgTable(
  "battlefields",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cellX: integer("cell_x").notNull(),
    cellY: integer("cell_y").notNull(),
    casualties: real("casualties").default(0).notNull(),
    mix: jsonb("mix").$type<Record<string, number>>().default({}).notNull(),
    firstAt: timestamp("first_at").defaultNow().notNull(),
    lastAt: timestamp("last_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("battlefields_cell_idx").on(t.cellX, t.cellY)],
);
