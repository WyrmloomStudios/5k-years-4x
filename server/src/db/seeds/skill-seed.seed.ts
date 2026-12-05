import type { DB, skillTargetTypeEnum } from "../index.js";
import {
  commanderSkills,
  commanderSkillSlotEnum,
  skills,
  type skillTypeEnum,
  type SkillEffect,
} from "../schema.js";
import {
  attrs,
  bleed,
  burn,
  poison,
  cleanse,
  cleave,
  control,
  critToDot,
  damage,
  decoyRally,
  decoyRallyExtension,
  dotAdvance,
  rage,
  guaranteedCrit,
  heal,
  leech,
  linear,
  momentum,
  rageDrain,
  range,
  statBuff,
  statConvert,
  statDebuff,
  table,
} from "./skill-effect.builders.js";
import { inArray } from "drizzle-orm";

export type SkillType = (typeof skillTypeEnum.enumValues)[number];
export type SkillTargetType = (typeof skillTargetTypeEnum.enumValues)[number];
export type CommanderSkillSlot =
  (typeof commanderSkillSlotEnum.enumValues)[number];

export interface StaticSkill {
  name: string;
  type: SkillType;
  effects: SkillEffect[];
  isNativePrimary?: boolean;
  isNativeSecondary?: boolean;
  iconKey: string;
  descriptionTemplate: string;
  defaultAnimationKey: string;
  targetType: SkillTargetType;
  rageRequirement?: number;
}

export const STATIC_SKILLS: readonly StaticSkill[] = [
  {
    name: "Companion's Charge",
    type: "triggered",
    isNativePrimary: true,
    iconKey: "art/icons/skills/companions_charge",
    targetType: "single",
    descriptionTemplate:
      "Whenever Alexander's wedge charges through an enemy, the charge becomes Companion's Charge. It deals {{damage.amount}} Physical Damage to the first enemy it hits and rides on through. Striking from the flank or rear lands an additional hit of 400 Physical Damage and drains {{rage_drain.amount}} of the target's Rage. After the hit his march speed surges by {{stat_buff.marchSpeed}}% for 3 seconds to carry him clear.",
    defaultAnimationKey: "animations/skills/companions_charge",
    effects: [
      damage(table(1400, 1425, 1450, 1475, 1500), {
        triggers: "on_charge",
        damageType: "physical",
      }),
      damage(table(400, 400, 400, 400, 400), {
        requiresFlank: true,
        triggers: "on_charge",
        damageType: "physical",
      }),
      rageDrain(table(100, 100, 100, 100, 100), {
        requiresFlank: true,
        triggers: "on_charge",
      }),
      statBuff("marchSpeed", table(30, 30, 30, 30, 30), {
        duration: linear(3),
        triggers: "on_charge",
      }),
    ],
  },
  {
    name: "Hammer's Momentum",
    type: "passive",
    isNativeSecondary: true,
    iconKey: "art/icons/skills/hammers_momentum",
    targetType: "self",
    descriptionTemplate:
      "Never engaged, always arriving. While Alexander's army is on the move and out of melee, it gains a stack of Hammer's Momentum every {{momentum.tick}} seconds, up to {{momentum.amount}} stacks. Each stack grants +{{stat_buff.cavalryAttack}}% Cavalry Attack, +{{stat_buff.chargeDamage}}% Charge Damage and +{{stat_buff.marchSpeed}}% March Speed. Speed is his strength: every 10% of march speed above base adds another +25% Charge Damage, and the melee slow never reduces it. Charge Damage boosts the Physical Damage of his wedge charge. Gentle turns keep the stacks and hard turns shed them; halting or melee contact resets them, ranged attacks do not. A wedge charge spends every stack on the hit.",
    defaultAnimationKey: "animations/skills/hammers_momentum",
    effects: [
      momentum(table(10, 10, 10, 10, 10), linear(2)),
      statBuff("cavalryAttack", table(3, 3, 3, 3, 3), { stacking: true }),
      statBuff("chargeDamage", table(3, 3, 3, 3, 3), { stacking: true }),
      statBuff("marchSpeed", table(2, 2, 2, 2, 2), { stacking: true }),
      statConvert("chargeDamage", "marchSpeed", table(250, 250, 250, 250, 250)),
    ],
  },
  {
    name: "Dragnet Sweep",
    type: "active",
    isNativePrimary: true,
    iconKey: "art/icons/skills/dragnet_sweep",
    targetType: "area",
    rageRequirement: 1000,
    descriptionTemplate:
      "The commander hurls a massive, weighted net towards a target location with a range of {{range.amount}}. All hostile units caught within the radius are instantly pulled toward the commanders army. The heavy net immediately deals {{damage.amount}} Physical Damage and inflicts a Crushing Slow, reducing target movement speed by {{control.amount}}% for 3 seconds and attack speed by {{stat_debuff.attackSpeed}}% for 4 seconds.",
    defaultAnimationKey: "animations/skills/dragnet_sweep",
    effects: [
      range(table(10, 11, 12, 13, 15)),
      damage(table(600, 650, 700, 700, 800)),
      control("slow", table(40, 40, 40, 40, 40), linear(3)),
      statDebuff("attackSpeed", table(2.5, 5, 7.5, 7.5, 12), {
        duration: linear(4),
      }),
    ],
  },
  {
    name: "Spacing Advantage",
    type: "passive",
    isNativeSecondary: true,
    iconKey: "art/icons/skills/spacing_advantage",
    targetType: "self",
    descriptionTemplate:
      "The commander's troops gain a {{stat_buff.evasionChance}}% chance to Evade incoming normal attacks. While attacking a Slowed enemy, their strikes gain Cleave, striking up to {{cleave.targets}} additional engaged enemies for {{cleave.amount}}% of the primary hit.",
    defaultAnimationKey: "animations/skills/spacing_advantage",
    effects: [
      statBuff("marchSpeed", table(10, 10, 10, 10, 10)),
      statBuff("evasionChance", table(3, 6, 9, 12, 15)),
      cleave(table(20, 25, 35, 40, 50), table(2, 2, 2, 3, 3), {
        requiresStatuses: "slow",
      }),
    ],
  },
  {
    name: "Ardent Thrust",
    type: "active",
    isNativePrimary: true,
    iconKey: "art/icons/skills/ardent_thrust",
    targetType: "single",
    rageRequirement: 1000,
    descriptionTemplate:
      "Lancelot lunges forward with a devastating, pinpoint thrust aimed at an enemy's weak point, dealing {{damage.amount}} Physical Damage and reducing the target's Armor by {{stat_debuff.defense}}% for 3 seconds. If Lancelot’s army is currently under a healing effect or was healed within the last 2 ticks, this strike is a guaranteed Critical Strike, scaling its damage by his Critical Damage multiplier.",
    defaultAnimationKey: "animations/skills/ardent_thrust",
    effects: [
      damage(table(600, 750, 900, 1050, 1200)),
      statDebuff("defense", table(2, 5, 10, 15, 20), { duration: linear(3) }),
      guaranteedCrit({ triggers: "on_heal", duration: linear(2) }),
    ],
  },
  {
    name: "Champion's Riposte",
    type: "passive",
    isNativeSecondary: true,
    iconKey: "art/icons/skills/champions_riposte",
    targetType: "self",
    descriptionTemplate:
      "Every 5th combat tick, Lancelot increases his army's evasion chance by {{stat_buff.evasionChance}}% and block chance by {{stat_buff.blockChance}}% for the next 2 ticks. Whenever his army successfully Evades or Blocks an incoming attack, Lancelot instantly unleashes a counter-strike dealing {{damage.amount}} area damage to up to {{damage.targets}} adjacent targets.",
    defaultAnimationKey: "animations/skills/champions_riposte",
    effects: [
      statBuff("evasionChance", table(15, 15, 15, 15, 15), {
        duration: linear(2),
        tick: linear(5),
        triggers: "on_interval",
      }),
      statBuff("blockChance", table(15, 15, 15, 15, 15), {
        duration: linear(2),
        tick: linear(5),
        triggers: "on_interval",
      }),
      damage(table(250, 250, 250, 250, 250), {
        targets: table(2, 2, 2, 2, 2),
        triggers: ["on_evade", "on_block"],
      }),
    ],
  },
  {
    name: "Soldier Of Fortune",
    type: "passive",
    isNativePrimary: true,
    iconKey: "art/icons/skills/soldier_of_fortune",
    targetType: "self",
    descriptionTemplate:
      "Increases march speed by {{stat_buff.marchSpeed}}%. Increases cavalry attack by {{stat_buff.cavalryAttack}}%. Decreases cavalry melee defense by {{stat_buff.cavalryDefense}}%.",
    defaultAnimationKey: "animations/skills/soldier_of_fortune",
    effects: [
      statBuff("marchSpeed", table(4, 10, 17, 25, 35)),
      statBuff("cavalryAttack", linear(4, 4)),
      statBuff("cavalryDefense", linear(-2, -2)),
    ],
  },
  {
    name: "Piercing Bolt",
    type: "active",
    iconKey: "art/icons/skills/piercing_bolt",
    targetType: "single",
    rageRequirement: 1000,
    descriptionTemplate:
      "Fires a bolt dealing {{damage.amount}} physical damage to a single target with a {{dot.chance}}% chance to cause {{dot.bleed}} bleeding damage. Every {{dot.tick}} second(s) for {{dot.duration}} seconds.",
    defaultAnimationKey: "animations/skills/piercing_bolt",
    effects: [
      damage(
        attrs(table(450, 550, 650, 750, 900), {
          strength: 0.75,
          dexterity: 1.0,
        }),
      ),
      bleed(attrs(linear(40, 10), { dexterity: 0.75 }), {
        chance: linear(5, 2),
        tick: linear(1),
        duration: linear(10),
      }),
    ],
  },
  {
    name: "Precision Calibration",
    type: "passive",
    isNativeSecondary: true,
    iconKey: "art/icons/skills/precision_calibration",
    targetType: "self",
    descriptionTemplate:
      "Converts {{stat_convert.critDamage}}% of Attack Speed into Crit " +
      "Damage. Grants {{stat_buff.critChance}}% base Crit Chance. Critical " +
      "hits grant {{rage.amount}} rage.",
    defaultAnimationKey: "animations/skills/precision_calibration",
    effects: [
      statConvert("critDamage", "attackSpeed", table(10, 15, 20, 25, 35)),
      statBuff("critChance", table(0, 0, 5, 10, 15)),
      rage(table(0, 0, 0, 0, 2), "on_crit"),
    ],
  },
  {
    name: "Deadeye Focus",
    type: "passive",
    isNativeSecondary: true,
    iconKey: "art/icons/skills/deadeye_focus",
    targetType: "self",
    descriptionTemplate:
      "Slows your attacks to line up killing blows. Consumes " +
      "{{stat_convert.attackSpeed}}% of Attack Speed, granting " +
      "{{stat_convert.critDamage}}% of Attack Speed as Crit Damage.",
    defaultAnimationKey: "animations/skills/deadeye_focus",
    effects: [
      statConvert("critDamage", "attackSpeed", table(5, 6, 7, 8, 12), {
        fromAmount: table(10, 10, 10, 10, 10),
      }),
    ],
  },
  {
    name: "The Leper King's Defiance",
    type: "active",
    isNativePrimary: true,
    iconKey: "art/icons/skills/the_leper_kings_defiance",
    targetType: "single",
    rageRequirement: 1000,
    descriptionTemplate:
      "Baldwin IV unleashes a devastating attack on a single target, dealing {{damage.amount}} physical damage {{damage.amount.scalesWith}} and increases his army's defense by {{stat_buff.defense}}% for 3 seconds and heals his army for {{heal.amount}} {{heal.amount.scalesWith}}.",
    defaultAnimationKey: "animations/skills/the_leper_kings_defiance",
    effects: [
      damage(attrs(table(600, 750, 900, 1050, 1200), { strength: 0.75 })),
      statBuff("defense", table(20, 22, 25, 28, 33), { duration: linear(3) }),
      heal(
        attrs(table(500, 600, 700, 850, 1000), {
          intelligence: 0.3,
          leadership: 0.5,
        }),
      ),
    ],
  },
  {
    name: "Crown of Thorns",
    type: "passive",
    isNativeSecondary: true,
    iconKey: "art/icons/skills/crown_of_thorns",
    targetType: "self",
    descriptionTemplate:
      "When Baldwin IV's army is below {{stat_buff.healthThreshold}}% health, damage taken is reduced by {{stat_buff.damageTaken.abs}}% and healing received is increased by {{stat_buff.healingReceived}}%.",
    defaultAnimationKey: "animations/skills/crown_of_thorns",
    effects: [
      statBuff("damageTaken", table(-10, -12, -15, -18, -22), {
        triggers: "on_health_below",
        healthThreshold: linear(50),
      }),
      statBuff("healingReceived", table(10, 12, 15, 18, 22), {
        triggers: "on_health_below",
        healthThreshold: linear(50),
      }),
    ],
  },
  {
    name: "Feint Strike",
    type: "active",
    isNativePrimary: true,
    iconKey: "art/icons/skills/feint_strike",
    targetType: "single",
    rageRequirement: 1000,
    descriptionTemplate:
      "Deals direct damage to the target {{damage.amount}} and reduces target Defense by {{stat_debuff.defense}}% for 2 turns. When activated while leading a rally, all active decoy rallies from Shadow Clone Rally have their duration extended by {{decoy_rally.duration}} seconds.",
    defaultAnimationKey: "animations/skills/feint_strike",
    effects: [
      damage(attrs(table(600, 750, 900, 1050, 1200), { strength: 0.75 })),
      statDebuff("defense", table(10, 10, 12, 14, 16), { duration: linear(2) }),
      decoyRallyExtension(linear(2)),
    ],
  },
  {
    name: "Shadow Clone Rally",
    type: "passive",
    isNativeSecondary: true,
    iconKey: "art/icons/skills/shadow_clone_rally",
    targetType: "self",
    descriptionTemplate:
      "When this commander leads a rally against an enemy city or structure, the player may designate up to {{decoy_rally.targets}} additional enemy structures within {{range.amount}} of the true target to receive decoy rallies. Decoys display as genuine incoming rallies but carry no real troops and deal no real damage. The clone rally will automatically resolve after 20 seconds of collision with its target. All active decoy rallies from Shadow Clone Rally resolve immediately on primary skill activation.",
    defaultAnimationKey: "animations/skills/shadow_clone_rally",
    effects: [
      decoyRally(table(2, 2, 3, 3, 4)),
      range(table(20, 20, 25, 25, 30)),
    ],
  },
  {
    name: "A Thousand Cuts",
    type: "passive",
    isNativeSecondary: true,
    iconKey: "art/icons/skills/a_thousand_cuts",
    targetType: "single",
    descriptionTemplate:
      "This commander cannot critically strike. Whenever an attack would critically hit, it instead applies a Bleed stack: the full critical damage is dealt over {{crit_to_dot.duration}} seconds.",
    defaultAnimationKey: "animations/skills/a_thousand_cuts",
    effects: [critToDot("bleed", table(60, 50, 40, 30, 18))],
  },
  {
    name: "Overdose",
    type: "active",
    isNativePrimary: true,
    iconKey: "art/icons/skills/overdose",
    targetType: "single",
    rageRequirement: 1000,
    descriptionTemplate:
      "Instantly advances every active Bleed on the target by {{dot_advance.duration}} seconds, dealing that much of each stack's remaining damage at once as direct damage.",
    defaultAnimationKey: "art/animations/skills/overdose",
    effects: [dotAdvance(table(1, 1.5, 2, 2.5, 3), { only: "bleed" })],
  },
  {
    name: "Bounty Of The Nile",
    type: "passive",
    isNativePrimary: true,
    iconKey: "art/icons/skills/bounty_of_the_nile",
    targetType: "self",
    descriptionTemplate:
      "While this army is gathering a world node, materials it brings back have a {{stat_buff.materialUpgradeChance}}% chance to come out one grade higher, and the army carries {{stat_buff.troopLoadCapacity}}% more load. Marches aimed at a world node also move {{stat_buff.marchSpeed}}% faster.",
    defaultAnimationKey: "animations/skills/bounty_of_the_nile",
    effects: [
      statBuff("materialUpgradeChance", table(10, 12.5, 15, 17.5, 20), {
        requiresTargets: "resource_node",
      }),
      statBuff("troopLoadCapacity", table(8, 12, 16, 20, 24), {
        requiresTargets: "resource_node",
      }),
      statBuff("marchSpeed", table(7.5, 10, 12.5, 15, 17.5), {
        requiresTargets: "resource_node",
      }),
    ],
  },
  {
    name: "Serpent's Blessing",
    type: "passive",
    isNativeSecondary: true,
    iconKey: "art/icons/skills/serpents_blessing",
    targetType: "single",
    descriptionTemplate:
      "Attacks have a {{dot.chance}}% chance to poison the target for {{dot.amount}} damage per second over {{dot.duration}} seconds. All poison damage this army deals heals for {{leech.amount}}% of the amount, restoring the lowest-health ally within {{range.amount}} units, or this army when no ally is in range.",
    defaultAnimationKey: "animations/skills/serpents_blessing",
    effects: [
      poison(attrs(table(20, 25, 30, 35, 40), { intelligence: 0.15 }), {
        triggers: "on_attack",
        chance: table(10, 12, 15, 18, 20),
        duration: linear(6),
      }),
      leech(table(40, 45, 50, 55, 60), {
        triggers: "on_dot_damage",
        requiresStatuses: "poison",
        healPriority: "allies",
      }),
      range(linear(20)),
    ],
  },
  {
    name: "Sovereign Grace",
    type: "active",
    isNativePrimary: true,
    iconKey: "art/icons/skills/sovereign_grace",
    targetType: "area",
    rageRequirement: 900,
    descriptionTemplate:
      "The commander's presence steadies the field, instantly healing wounded troops in their own march and in up to {{range.targets}} allied marches within {{range.amount}} for {{heal.amount}} {{heal.amount.scalesWith}}. Every march reached gains {{stat_buff.attack}}% Attack and {{stat_buff.marchSpeed}}% March Speed for {{stat_buff.duration}} seconds, and each of their commanders instantly recovers {{rage.amount}} Rage.",
    defaultAnimationKey: "animations/skills/sovereign_grace",
    effects: [
      range(linear(20), { targets: linear(4) }),
      heal(
        attrs(table(600, 750, 900, 1050, 1200), {
          intelligence: 0.5,
          leadership: 0.3,
        }),
      ),
      statBuff("attack", table(20, 22, 25, 28, 33), { duration: linear(4) }),
      statBuff("marchSpeed", table(15, 16, 18, 20, 22), {
        duration: linear(4),
      }),
      rage(linear(50)),
    ],
  },
  {
    name: "Courtly Benediction",
    type: "passive",
    isNativeSecondary: true,
    iconKey: "art/icons/skills/courtly_benediction",
    targetType: "area",
    descriptionTemplate:
      "Every {{heal.tick}} seconds in combat, a wave of grace washes over this army and the lowest-health allied march within {{range.amount}}, healing {{heal.amount}} {{heal.amount.scalesWith}}, stripping {{cleanse.amount}} negative effect from each, and raising their Defense by {{stat_buff.defense}}% for {{stat_buff.duration}} seconds.",
    defaultAnimationKey: "animations/skills/courtly_benediction",
    effects: [
      range(linear(15), { targets: linear(1) }),
      heal(
        attrs(table(150, 185, 220, 260, 300), {
          intelligence: 0.2,
          leadership: 0.1,
        }),
        {
          tick: linear(4),
          triggers: "on_interval",
          healPriority: "allies",
        },
      ),
      cleanse(linear(1), { tick: linear(4), triggers: "on_interval" }),
      statBuff("defense", table(10, 11, 12, 14, 16), {
        duration: linear(2),
        tick: linear(4),
        triggers: "on_interval",
      }),
    ],
  },
  {
    name: "Sundering Blow",
    type: "active",
    iconKey: "art/icons/skills/sundering_blow",
    targetType: "single",
    rageRequirement: 1000,
    descriptionTemplate:
      "Deals {{damage.amount}} Physical Damage to the target and reduces its defense by {{stat_debuff.defense}}% for {{stat_debuff.duration}} seconds.",
    defaultAnimationKey: "animations/skills/sundering_blow",
    effects: [
      damage(attrs(table(450, 550, 650, 750, 900), { strength: 0.5 })),
      statDebuff("defense", table(6, 8, 10, 12, 15), { duration: linear(4) }),
    ],
  },
  {
    name: "Venomed Edge",
    type: "passive",
    iconKey: "art/icons/skills/venomed_edge",
    targetType: "single",
    descriptionTemplate:
      "Attacks have a {{dot.chance}}% chance to poison the target for {{dot.amount}} damage per second over {{dot.duration}} seconds. Poisoned armies receive 25% less healing.",
    defaultAnimationKey: "animations/skills/venomed_edge",
    effects: [
      poison(attrs(table(15, 20, 25, 30, 40), { dexterity: 0.2 }), {
        triggers: "on_attack",
        chance: table(10, 12, 15, 18, 20),
        duration: linear(6),
      }),
    ],
  },
  {
    name: "Pitch Volley",
    type: "active",
    iconKey: "art/icons/skills/pitch_volley",
    targetType: "single",
    rageRequirement: 1000,
    descriptionTemplate:
      "Deals {{damage.amount}} Magical Damage to the target and sets it alight for {{dot.amount}} damage every half second over {{dot.duration}} seconds. Burning armies have 10% less defense.",
    defaultAnimationKey: "animations/skills/pitch_volley",
    effects: [
      damage(attrs(table(350, 450, 550, 650, 800), { intelligence: 0.6 }), {
        damageType: "magical",
      }),
      burn(attrs(table(40, 50, 60, 75, 90), { intelligence: 0.1 }), {
        duration: linear(4),
      }),
    ],
  },
  {
    name: "Deep Wounds",
    type: "passive",
    iconKey: "art/icons/skills/deep_wounds",
    targetType: "single",
    descriptionTemplate:
      "Critical hits leave the target bleeding for {{dot.fromAmount}}% of the damage dealt over {{dot.duration}} seconds.",
    defaultAnimationKey: "animations/skills/deep_wounds",
    effects: [
      bleed(null, {
        triggers: "on_crit",
        fromAmount: table(20, 25, 30, 35, 40),
        duration: linear(6),
      }),
    ],
  },
];

export async function seedStaticSkills(db: DB) {
  await db.insert(skills).values(
    STATIC_SKILLS.map((skill) => ({
      ...skill,
    })),
  );
}

export async function attachSkillToCommander(
  tx: any,
  slots: { name: string; slotType: CommanderSkillSlot }[],
  commanderId: string,
) {
  type Skill = {
    id: string;
    name: string;
  };

  const skillNames = slots.map((slot) => slot.name);
  const foundSkills: Skill[] = await tx
    .select({ id: skills.id, name: skills.name })
    .from(skills)
    .where(inArray(skills.name, skillNames));

  const skillIdByName = new Map(
    foundSkills.map((skill) => [skill.name, skill.id]),
  );

  const missing = skillNames.filter((name) => !skillIdByName.has(name));
  if (missing.length > 0) {
    throw new Error(`Skills not found: ${missing.join(", ")}`);
  }

  await tx.insert(commanderSkills).values(
    slots.map((slot) => ({
      commanderId: commanderId,
      skillId: skillIdByName.get(slot.name)!,
      slotType: slot.slotType,
    })),
  );
}
