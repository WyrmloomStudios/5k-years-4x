import { eq, inArray } from "drizzle-orm";
import type { DB } from "../index.js";
import {
  commanderTalentTrees,
  skills,
  talents,
  talentTrees,
  type CommanderSpecialization,
  type SkillEffect,
} from "../schema.js";
import {
  rage,
  linear,
  statBuff,
  statDebuff,
  table,
} from "./skill-effect.builders.js";

export interface StaticTalent {
  name: string;
  iconKey: string;
  descriptionTemplate: string;
  maxRank: number;
  gridRow: number;
  gridColumn: number;
  requires?: string;
  requiresPointsInTree?: number;
  effects: SkillEffect[];
  grantsSkill?: string;
}

export interface StaticTalentTree {
  name: string;
  specialization: CommanderSpecialization;
  iconKey: string;
  talents: StaticTalent[];
}

export const STATIC_TALENT_TREES: readonly StaticTalentTree[] = [
  {
    name: "Infantry",
    specialization: "infantry",
    iconKey: "art/icons/talents/tree_infantry",
    talents: [
      {
        name: "Braced Ranks",
        iconKey: "art/icons/talents/braced_ranks",
        descriptionTemplate:
          "Increases infantry defense by {{stat_buff.infantryDefense}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("infantryDefense", table(0.5, 1, 1.5))],
      },
      {
        name: "Iron Discipline",
        iconKey: "art/icons/talents/iron_discipline",
        descriptionTemplate:
          "Increases infantry attack by {{stat_buff.infantryAttack}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("infantryAttack", table(1, 2, 3))],
      },
      {
        name: "Ironclad",
        iconKey: "art/icons/talents/ironclad",
        descriptionTemplate:
          "Increases infantry health by {{stat_buff.infantryHealth}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("infantryHealth", table(0.3, 0.6, 1))],
      },
      {
        name: "Fury and Flames",
        iconKey: "art/icons/talents/fury_and_flames",
        descriptionTemplate: "Normal attacks generate {{rage.amount}} rage.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [rage(table(3), "on_attack")],
      },
      {
        name: "Fleet Footed",
        iconKey: "art/icons/talents/fleet_footed",
        descriptionTemplate:
          "Increases march speed by {{stat_buff.marchSpeed}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statBuff("marchSpeed", table(2, 4, 6, 8, 10))],
      },
    ],
  },
  {
    name: "Bloodletting",
    specialization: "dps",
    iconKey: "art/icons/talents/tree_dps",
    talents: [
      {
        name: "Killing Edge",
        iconKey: "art/icons/talents/killing_edge",
        descriptionTemplate: "Increases attack by {{stat_buff.attack}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("attack", table(1, 2, 3))],
      },
      {
        name: "Exposed Weakness",
        iconKey: "art/icons/talents/exposed_weakness",
        descriptionTemplate:
          "Increases crit chance by {{stat_buff.critChance}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("critChance", table(0.5, 1, 1.5))],
      },
      {
        name: "Overwhelm",
        iconKey: "art/icons/talents/overwhelm",
        descriptionTemplate:
          "Increases crit damage by {{stat_buff.critDamage}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("critDamage", table(2, 4, 6))],
      },
      {
        name: "Bloodlust",
        iconKey: "art/icons/talents/bloodlust",
        descriptionTemplate: "Critical hits generate {{rage.amount}} rage.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [rage(table(2), "on_crit")],
      },
      {
        name: "Relentless Assault",
        iconKey: "art/icons/talents/relentless_assault",
        descriptionTemplate:
          "Increases attack speed by {{stat_buff.attackSpeed}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statBuff("attackSpeed", table(1, 2, 3, 4, 5))],
      },
    ],
  },
  {
    name: "Bulwark",
    specialization: "tank",
    iconKey: "art/icons/talents/tree_tank",
    talents: [
      {
        name: "Hardened Plate",
        iconKey: "art/icons/talents/hardened_plate",
        descriptionTemplate: "Increases defense by {{stat_buff.defense}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("defense", table(0.5, 1, 1.5))],
      },
      {
        name: "Deep Reserves",
        iconKey: "art/icons/talents/deep_reserves",
        descriptionTemplate: "Increases health by {{stat_buff.health}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("health", table(0.3, 0.6, 1))],
      },
      {
        name: "Shield Practice",
        iconKey: "art/icons/talents/shield_practice",
        descriptionTemplate:
          "Increases block chance by {{stat_buff.blockChance}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("blockChance", table(0.5, 1, 1.5))],
      },
      {
        name: "Bracing Stance",
        iconKey: "art/icons/talents/bracing_stance",
        descriptionTemplate:
          "Blocking an attack generates {{rage.amount}} rage.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [rage(table(2), "on_block")],
      },
      {
        name: "Immovable",
        iconKey: "art/icons/talents/immovable",
        descriptionTemplate:
          "Reduces damage taken by {{stat_debuff.damageTaken}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statDebuff("damageTaken", table(0.5, 1, 1.5, 2, 2.5))],
      },
    ],
  },
  {
    name: "Attendance",
    specialization: "support",
    iconKey: "art/icons/talents/tree_support",
    talents: [
      {
        name: "Field Medicine",
        iconKey: "art/icons/talents/field_medicine",
        descriptionTemplate:
          "Increases healing received by {{stat_buff.healingReceived}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("healingReceived", table(2, 4, 6))],
      },
      {
        name: "Steady Hands",
        iconKey: "art/icons/talents/steady_hands",
        descriptionTemplate: "Increases defense by {{stat_buff.defense}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("defense", table(0.5, 1, 1.5))],
      },
      {
        name: "Warm Rations",
        iconKey: "art/icons/talents/warm_rations",
        descriptionTemplate: "Increases health by {{stat_buff.health}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("health", table(0.3, 0.6, 1))],
      },
      {
        name: "Rallying Presence",
        iconKey: "art/icons/talents/rallying_presence",
        descriptionTemplate:
          "Increases leadership by {{stat_buff.leadership}}%.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [statBuff("leadership", table(1, 2, 3))],
      },
      {
        name: "Forced Pace",
        iconKey: "art/icons/talents/forced_pace",
        descriptionTemplate:
          "Increases march speed by {{stat_buff.marchSpeed}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statBuff("marchSpeed", table(2, 4, 6, 8, 10))],
      },
    ],
  },
  {
    name: "Exaltation",
    specialization: "buff",
    iconKey: "art/icons/talents/tree_buff",
    talents: [
      {
        name: "Battle Hymn",
        iconKey: "art/icons/talents/battle_hymn",
        descriptionTemplate: "Increases attack by {{stat_buff.attack}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("attack", table(1, 2, 3))],
      },
      {
        name: "Iron Chorus",
        iconKey: "art/icons/talents/iron_chorus",
        descriptionTemplate: "Increases defense by {{stat_buff.defense}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("defense", table(0.5, 1, 1.5))],
      },
      {
        name: "Enduring Verse",
        iconKey: "art/icons/talents/enduring_verse",
        descriptionTemplate: "Increases health by {{stat_buff.health}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("health", table(0.3, 0.6, 1))],
      },
      {
        name: "Crescendo",
        iconKey: "art/icons/talents/crescendo",
        descriptionTemplate: "Normal attacks generate {{rage.amount}} rage.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [rage(table(2), "on_attack")],
      },
      {
        name: "Standard Bearer",
        iconKey: "art/icons/talents/standard_bearer",
        descriptionTemplate:
          "Increases leadership by {{stat_buff.leadership}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statBuff("leadership", table(1, 2, 3, 4, 5))],
      },
    ],
  },
  {
    name: "Provisioning",
    specialization: "gathering",
    iconKey: "art/icons/talents/tree_gathering",
    talents: [
      {
        name: "Deep Pockets",
        iconKey: "art/icons/talents/deep_pockets",
        descriptionTemplate:
          "Increases troop load capacity by {{stat_buff.troopLoadCapacity}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("troopLoadCapacity", table(2, 4, 6))],
      },
      {
        name: "Surveyors Eye",
        iconKey: "art/icons/talents/surveyors_eye",
        descriptionTemplate:
          "Increases material upgrade chance by {{stat_buff.materialUpgradeChance}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("materialUpgradeChance", table(0.5, 1, 1.5))],
      },
      {
        name: "Sure Footing",
        iconKey: "art/icons/talents/sure_footing",
        descriptionTemplate:
          "Increases march speed toward resource nodes by {{stat_buff.marchSpeed}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [
          statBuff("marchSpeed", table(1, 2, 3), {
            requiresTargets: "resource_node",
          }),
        ],
      },
      {
        name: "Light Loads",
        iconKey: "art/icons/talents/light_loads",
        descriptionTemplate: "Increases speed by {{stat_buff.speed}}%.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [statBuff("speed", table(1, 2, 3))],
      },
      {
        name: "Caravan Routes",
        iconKey: "art/icons/talents/caravan_routes",
        descriptionTemplate:
          "Increases troop load capacity by {{stat_buff.troopLoadCapacity}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statBuff("troopLoadCapacity", table(2, 4, 6, 8, 10))],
      },
    ],
  },
  {
    name: "Watchpost",
    specialization: "garrison",
    iconKey: "art/icons/talents/tree_garrison",
    talents: [
      {
        name: "Fortified Walls",
        iconKey: "art/icons/talents/fortified_walls",
        descriptionTemplate: "Increases defense by {{stat_buff.defense}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("defense", table(0.5, 1, 1.5))],
      },
      {
        name: "Stockpiled Arrows",
        iconKey: "art/icons/talents/stockpiled_arrows",
        descriptionTemplate:
          "Increases archer attack by {{stat_buff.archerAttack}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("archerAttack", table(1, 2, 3))],
      },
      {
        name: "Manned Ramparts",
        iconKey: "art/icons/talents/manned_ramparts",
        descriptionTemplate: "Increases health by {{stat_buff.health}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("health", table(0.3, 0.6, 1))],
      },
      {
        name: "Hold Fast",
        iconKey: "art/icons/talents/hold_fast",
        descriptionTemplate:
          "Increases block chance by {{stat_buff.blockChance}}%.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [statBuff("blockChance", table(0.5, 1, 1.5))],
      },
      {
        name: "Entrenched",
        iconKey: "art/icons/talents/entrenched",
        descriptionTemplate:
          "Reduces damage taken by {{stat_debuff.damageTaken}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statDebuff("damageTaken", table(0.5, 1, 1.5, 2, 2.5))],
      },
    ],
  },
  {
    name: "Subjugation",
    specialization: "conquest",
    iconKey: "art/icons/talents/tree_conquest",
    talents: [
      {
        name: "Siegecraft",
        iconKey: "art/icons/talents/siegecraft",
        descriptionTemplate:
          "Increases siege attack by {{stat_buff.siegeAttack}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("siegeAttack", table(1, 2, 3))],
      },
      {
        name: "Breach",
        iconKey: "art/icons/talents/breach",
        descriptionTemplate:
          "Increases attack against kingdoms by {{stat_buff.attack}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [
          statBuff("attack", table(1, 2, 3), { requiresTargets: "kingdom" }),
        ],
      },
      {
        name: "War Machines",
        iconKey: "art/icons/talents/war_machines",
        descriptionTemplate: "Increases siege by {{stat_buff.siege}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("siege", table(1, 2, 3))],
      },
      {
        name: "Spoils Of War",
        iconKey: "art/icons/talents/spoils_of_war",
        descriptionTemplate:
          "Increases troop load capacity by {{stat_buff.troopLoadCapacity}}%.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [statBuff("troopLoadCapacity", table(2, 4, 6))],
      },
      {
        name: "Forced March",
        iconKey: "art/icons/talents/forced_march",
        descriptionTemplate:
          "Increases march speed by {{stat_buff.marchSpeed}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statBuff("marchSpeed", table(2, 4, 6, 8, 10))],
      },
    ],
  },
  {
    name: "Dominion",
    specialization: "control",
    iconKey: "art/icons/talents/tree_control",
    talents: [
      {
        name: "Precise Strikes",
        iconKey: "art/icons/talents/precise_strikes",
        descriptionTemplate:
          "Increases hit chance by {{stat_buff.hitChance}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("hitChance", table(1, 2, 3))],
      },
      {
        name: "Disruption",
        iconKey: "art/icons/talents/disruption",
        descriptionTemplate:
          "Increases attack speed by {{stat_buff.attackSpeed}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("attackSpeed", table(1, 2, 3))],
      },
      {
        name: "Footwork",
        iconKey: "art/icons/talents/footwork",
        descriptionTemplate:
          "Increases evasion chance by {{stat_buff.evasionChance}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("evasionChance", table(0.5, 1, 1.5))],
      },
      {
        name: "Seize Tempo",
        iconKey: "art/icons/talents/seize_tempo",
        descriptionTemplate:
          "Evading an attack generates {{rage.amount}} rage.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [rage(table(2), "on_evade")],
      },
      {
        name: "Unbroken Will",
        iconKey: "art/icons/talents/unbroken_will",
        descriptionTemplate:
          "Reduces damage taken by {{stat_debuff.damageTaken}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statDebuff("damageTaken", table(0.5, 1, 1.5, 2, 2.5))],
      },
    ],
  },
  {
    name: "Phalanx",
    specialization: "spearmen",
    iconKey: "art/icons/talents/tree_spearmen",
    talents: [
      {
        name: "Braced Pikes",
        iconKey: "art/icons/talents/braced_pikes",
        descriptionTemplate:
          "Increases spearmen defense by {{stat_buff.spearmenDefense}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("spearmenDefense", table(0.5, 1, 1.5))],
      },
      {
        name: "Thrusting Drill",
        iconKey: "art/icons/talents/thrusting_drill",
        descriptionTemplate:
          "Increases spearmen attack by {{stat_buff.spearmenAttack}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("spearmenAttack", table(1, 2, 3))],
      },
      {
        name: "Hardened Shafts",
        iconKey: "art/icons/talents/hardened_shafts",
        descriptionTemplate:
          "Increases spearmen health by {{stat_buff.spearmenHealth}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("spearmenHealth", table(0.3, 0.6, 1))],
      },
      {
        name: "Set Against Charge",
        iconKey: "art/icons/talents/set_against_charge",
        descriptionTemplate:
          "Increases block chance by {{stat_buff.blockChance}}%.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [statBuff("blockChance", table(0.5, 1, 1.5))],
      },
      {
        name: "Advancing Wall",
        iconKey: "art/icons/talents/advancing_wall",
        descriptionTemplate:
          "Increases march speed by {{stat_buff.marchSpeed}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statBuff("marchSpeed", table(2, 4, 6, 8, 10))],
      },
    ],
  },
  {
    name: "Artistry",
    specialization: "skill",
    iconKey: "art/icons/talents/tree_skill",
    talents: [
      {
        name: "Sharp Study",
        iconKey: "art/icons/talents/sharp_study",
        descriptionTemplate:
          "Increases intelligence by {{stat_buff.intelligence}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("intelligence", table(1, 2, 3))],
      },
      {
        name: "Focused Mind",
        iconKey: "art/icons/talents/focused_mind",
        descriptionTemplate:
          "Increases crit chance by {{stat_buff.critChance}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("critChance", table(0.5, 1, 1.5))],
      },
      {
        name: "Deft Hands",
        iconKey: "art/icons/talents/deft_hands",
        descriptionTemplate: "Increases dexterity by {{stat_buff.dexterity}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("dexterity", table(1, 2, 3))],
      },
      {
        name: "Quick Recovery",
        iconKey: "art/icons/talents/quick_recovery",
        descriptionTemplate: "Normal attacks generate {{rage.amount}} rage.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [rage(table(2), "on_attack")],
      },
      {
        name: "Channelled Fury",
        iconKey: "art/icons/talents/channelled_fury",
        descriptionTemplate: "Critical hits generate {{rage.amount}} rage.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [rage(table(1, 2, 3, 4, 5), "on_crit")],
      },
    ],
  },
  {
    name: "Beast Hunter",
    specialization: "slayer",
    iconKey: "art/icons/talents/tree_slayer",
    talents: [
      {
        name: "Monster Lore",
        iconKey: "art/icons/talents/monster_lore",
        descriptionTemplate:
          "Increases attack against barbarians by {{stat_buff.attack}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [
          statBuff("attack", table(1, 2, 3), { requiresTargets: "npc" }),
        ],
      },
      {
        name: "Thick Hide",
        iconKey: "art/icons/talents/thick_hide",
        descriptionTemplate:
          "Reduces damage taken by {{stat_debuff.damageTaken}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statDebuff("damageTaken", table(0.5, 1, 1.5))],
      },
      {
        name: "Trackers Pace",
        iconKey: "art/icons/talents/trackers_pace",
        descriptionTemplate:
          "Increases march speed toward barbarians by {{stat_buff.marchSpeed}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [
          statBuff("marchSpeed", table(1, 2, 3), { requiresTargets: "npc" }),
        ],
      },
      {
        name: "Culling Blow",
        iconKey: "art/icons/talents/culling_blow",
        descriptionTemplate:
          "Increases crit damage by {{stat_buff.critDamage}}%.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [statBuff("critDamage", table(2, 4, 6))],
      },
      {
        name: "Trophy Hunter",
        iconKey: "art/icons/talents/trophy_hunter",
        descriptionTemplate:
          "Increases attack against barbarians by {{stat_buff.attack}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [
          statBuff("attack", table(1, 2, 3, 4, 5), {
            requiresTargets: "npc",
          }),
        ],
      },
    ],
  },
  {
    name: "Versatility",
    specialization: "hybrid",
    iconKey: "art/icons/talents/tree_hybrid",
    talents: [
      {
        name: "Balanced Guard",
        iconKey: "art/icons/talents/balanced_guard",
        descriptionTemplate: "Increases defense by {{stat_buff.defense}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("defense", table(0.5, 1, 1.5))],
      },
      {
        name: "Balanced Edge",
        iconKey: "art/icons/talents/balanced_edge",
        descriptionTemplate: "Increases attack by {{stat_buff.attack}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("attack", table(1, 2, 3))],
      },
      {
        name: "Balanced Frame",
        iconKey: "art/icons/talents/balanced_frame",
        descriptionTemplate: "Increases health by {{stat_buff.health}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("health", table(0.3, 0.6, 1))],
      },
      {
        name: "Adaptable",
        iconKey: "art/icons/talents/adaptable",
        descriptionTemplate: "Increases speed by {{stat_buff.speed}}%.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [statBuff("speed", table(1, 2, 3))],
      },
      {
        name: "Jack Of All Trades",
        iconKey: "art/icons/talents/jack_of_all_trades",
        descriptionTemplate:
          "Increases leadership by {{stat_buff.leadership}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statBuff("leadership", table(1, 2, 3, 4, 5))],
      },
    ],
  },
  {
    name: "Warhorn",
    specialization: "rally",
    iconKey: "art/icons/talents/tree_rally",
    talents: [
      {
        name: "Gathering Call",
        iconKey: "art/icons/talents/gathering_call",
        descriptionTemplate:
          "Increases leadership by {{stat_buff.leadership}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 0,
        effects: [statBuff("leadership", table(1, 2, 3))],
      },
      {
        name: "Massed Ranks",
        iconKey: "art/icons/talents/massed_ranks",
        descriptionTemplate: "Increases health by {{stat_buff.health}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 1,
        effects: [statBuff("health", table(0.3, 0.6, 1))],
      },
      {
        name: "Coordinated Charge",
        iconKey: "art/icons/talents/coordinated_charge",
        descriptionTemplate: "Increases attack by {{stat_buff.attack}}%.",
        maxRank: 3,
        gridRow: 0,
        gridColumn: 2,
        effects: [statBuff("attack", table(1, 2, 3))],
      },
      {
        name: "Signal Fires",
        iconKey: "art/icons/talents/signal_fires",
        descriptionTemplate: "Normal attacks generate {{rage.amount}} rage.",
        maxRank: 3,
        gridRow: 1,
        gridColumn: 0,
        effects: [rage(table(2), "on_attack")],
      },
      {
        name: "Muster Speed",
        iconKey: "art/icons/talents/muster_speed",
        descriptionTemplate:
          "Increases march speed by {{stat_buff.marchSpeed}}%.",
        maxRank: 5,
        gridRow: 1,
        gridColumn: 2,
        effects: [statBuff("marchSpeed", table(2, 4, 6, 8, 10))],
      },
    ],
  },
];

export async function seedStaticTalents(db: DB) {
  const existing = await db.select().from(talentTrees).limit(1);
  if (existing.length > 0) return;

  const grantedSkillNames = STATIC_TALENT_TREES.flatMap((tree) =>
    tree.talents
      .map((talent) => talent.grantsSkill)
      .filter((name): name is string => typeof name === "string"),
  );

  await db.transaction(async (tx) => {
    const skillIdByName = new Map<string, string>();
    if (grantedSkillNames.length > 0) {
      const grantedSkills = await tx
        .select({ id: skills.id, name: skills.name })
        .from(skills)
        .where(inArray(skills.name, grantedSkillNames));

      for (const skill of grantedSkills)
        skillIdByName.set(skill.name, skill.id);

      const missing = grantedSkillNames.filter(
        (name) => !skillIdByName.has(name),
      );
      if (missing.length > 0) {
        throw new Error(`Granted skills not found: ${missing.join(", ")}`);
      }
    }

    for (const tree of STATIC_TALENT_TREES) {
      const [insertedTree] = await tx
        .insert(talentTrees)
        .values({
          name: tree.name,
          specialization: tree.specialization,
          iconKey: tree.iconKey,
        })
        .returning({ id: talentTrees.id });
      if (!insertedTree) {
        throw new Error(`Failed to insert talent tree: ${tree.name}`);
      }

      const talentIdByName = new Map<string, string>();
      for (const talent of tree.talents) {
        const requiresTalentId = talent.requires
          ? talentIdByName.get(talent.requires)
          : null;
        if (talent.requires && !requiresTalentId) {
          throw new Error(
            `${tree.name}/${talent.name} requires "${talent.requires}", which must be listed before it`,
          );
        }

        const [insertedTalent] = await tx
          .insert(talents)
          .values({
            treeId: insertedTree.id,
            name: talent.name,
            iconKey: talent.iconKey,
            descriptionTemplate: talent.descriptionTemplate,
            maxRank: talent.maxRank,
            gridRow: talent.gridRow,
            gridColumn: talent.gridColumn,
            requiresTalentId: requiresTalentId ?? null,
            requiresPointsInTree: talent.requiresPointsInTree ?? 0,
            effects: talent.effects,
            grantsSkillId: talent.grantsSkill
              ? skillIdByName.get(talent.grantsSkill)!
              : null,
          })
          .returning({ id: talents.id });
        if (!insertedTalent) {
          throw new Error(`Failed to insert talent: ${talent.name}`);
        }

        talentIdByName.set(talent.name, insertedTalent.id);
      }
    }
  });
}

export async function attachTalentTreesToCommander(
  tx: any,
  commanderName: string,
  commanderId: string,
  specializations: readonly CommanderSpecialization[],
) {
  if (specializations.length === 0) {
    throw new Error(`No specializations configured for ${commanderName}`);
  }

  const foundTrees: Array<{
    id: string;
    specialization: CommanderSpecialization;
  }> = await tx
    .select({
      id: talentTrees.id,
      specialization: talentTrees.specialization,
    })
    .from(talentTrees)
    .where(inArray(talentTrees.specialization, [...specializations]));

  const treeIdBySpecialization = new Map(
    foundTrees.map((tree) => [tree.specialization, tree.id]),
  );

  const missing = specializations.filter(
    (specialization) => !treeIdBySpecialization.has(specialization),
  );
  if (missing.length > 0) {
    throw new Error(
      `${commanderName} has no talent tree for: ${missing.join(", ")}`,
    );
  }

  await tx.insert(commanderTalentTrees).values(
    specializations.map((specialization, index) => ({
      commanderId,
      treeId: treeIdBySpecialization.get(specialization)!,
      displayOrder: index,
    })),
  );
}

export async function getTalentTree(db: DB, name: string) {
  return await db.query.talentTrees.findFirst({
    where: eq(talentTrees.name, name),
    columns: { id: true },
  });
}
