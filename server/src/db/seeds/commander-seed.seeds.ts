import { eq } from "drizzle-orm";
import type { DB } from "../index.js";
import {
  commanders,
  items,
  type CommanderSpecialization,
  type rarityEnum,
  type troopTypeEnum,
} from "../schema.js";
import { attachSkillToCommander } from "./skill-seed.seed.js";
import { attachTalentTreesToCommander } from "./talent-seed.seed.js";

export type TroopType = (typeof troopTypeEnum.enumValues)[number];
export type Rarity = (typeof rarityEnum.enumValues)[number];
export type { CommanderSpecialization };

export interface StaticCommander {
  name: string;
  title: string;
  type: TroopType[];
  hexIconKey: string;
  hexLockedKey: string;
  backgroundIllustrationKey: string;
  marchIconKey: string;
  marchConfirmKey: string;
  selectionCardKey: string;
  strength: number;
  dexterity: number;
  intelligence: number;
  siege: number;
  leadership: number;
  agility: number;
  specializations: CommanderSpecialization[];
  rarity: Rarity;
  marchSpeedMultiplier: number;
  nativeSkill: string;
  secondarySkill: string;
  unlockMedalKey: string;
}

export const STATIC_COMMANDERS: readonly StaticCommander[] = [
  {
    name: "Helen",
    title: "Of Sparta",
    type: ["infantry"],
    hexIconKey: "art/commander/hex/helen",
    hexLockedKey: "art/commander/hex/helen_locked",
    backgroundIllustrationKey: "art/commander/background/helen",
    marchIconKey: "art/commander/march/helen",
    marchConfirmKey: "art/commander/march/helen_confirm",
    selectionCardKey: "art/commander/selection_card/helen",
    strength: 3,
    dexterity: 5,
    intelligence: 13,
    siege: 2,
    leadership: 11,
    agility: 6,
    specializations: ["support", "buff", "gathering"],
    rarity: "epic",
    marchSpeedMultiplier: 1.0,
    nativeSkill: "Soldier Of Fortune",
    secondarySkill: "Precision Calibration",
    unlockMedalKey: "helen_medal",
  },
  {
    name: "Spartacus",
    title: "Scourge Of The Pit",
    type: ["spearmen"],
    hexIconKey: "art/commander/hex/spartacus",
    hexLockedKey: "art/commander/hex/spartacus_locked",
    backgroundIllustrationKey: "art/commander/background/spartacus",
    marchIconKey: "art/commander/march/spartacus",
    marchConfirmKey: "art/commander/march/spartacus_confirm",
    selectionCardKey: "art/commander/selection_card/spartacus",
    strength: 10,
    dexterity: 12,
    intelligence: 3,
    siege: 1,
    leadership: 7,
    agility: 11,
    specializations: ["dps", "control", "spearmen"],
    rarity: "legendary",
    marchSpeedMultiplier: 1.0,
    nativeSkill: "Dragnet Sweep",
    secondarySkill: "Spacing Advantage",
    unlockMedalKey: "spartacus_medal",
  },
  {
    name: "Lancelot",
    title: "Tempest Of Grace",
    type: ["infantry"],
    hexIconKey: "art/commander/hex/lancelot",
    hexLockedKey: "art/commander/hex/lancelot_locked",
    backgroundIllustrationKey: "art/commander/background/lancelot",
    marchIconKey: "art/commander/march/lancelot",
    marchConfirmKey: "art/commander/march/lancelot_confirm",
    selectionCardKey: "art/commander/selection_card/lancelot",
    strength: 8,
    dexterity: 12,
    intelligence: 3,
    siege: 2,
    leadership: 9,
    agility: 10,
    specializations: ["dps", "conquest", "infantry"],
    rarity: "legendary",
    marchSpeedMultiplier: 1.0,
    nativeSkill: "Ardent Thrust",
    secondarySkill: "Champion's Riposte",
    unlockMedalKey: "lancelot_medal",
  },
  {
    name: "Baldwin IV",
    title: "The Leper King",
    type: ["infantry"],
    hexIconKey: "art/commander/hex/baldwin",
    hexLockedKey: "art/commander/hex/baldwin_locked",
    backgroundIllustrationKey: "art/commander/background/baldwin",
    marchIconKey: "art/commander/march/baldwin",
    marchConfirmKey: "art/commander/march/baldwin_confirm",
    selectionCardKey: "art/commander/selection_card/baldwin",
    strength: 8,
    dexterity: 3,
    intelligence: 9,
    siege: 7,
    leadership: 12,
    agility: 5,
    specializations: ["infantry", "tank", "garrison"],
    rarity: "legendary",
    marchSpeedMultiplier: 0.9,
    nativeSkill: "The Leper King's Defiance",
    secondarySkill: "Crown of Thorns",
    unlockMedalKey: "baldwin_medal",
  },
  {
    name: "Katō Danzō",
    title: "Flying Katō",
    type: ["infantry", "cavalry", "archer"],
    hexIconKey: "art/commander/hex/kato_danzo",
    hexLockedKey: "art/commander/hex/kato_danzo_locked",
    backgroundIllustrationKey: "art/commander/background/kato_danzo",
    marchIconKey: "art/commander/march/kato_danzo",
    marchConfirmKey: "art/commander/march/kato_danzo_confirm",
    selectionCardKey: "art/commander/selection_card/kato_danzo",
    strength: 4,
    dexterity: 5,
    intelligence: 8,
    siege: 13,
    leadership: 9,
    agility: 5,
    specializations: ["conquest", "dps", "rally"],
    rarity: "legendary",
    marchSpeedMultiplier: 1.0,
    nativeSkill: "Feint Strike",
    secondarySkill: "Shadow Clone Rally",
    unlockMedalKey: "kato_danzo_medal",
  },
  {
    name: "Mochizuki Chiyome",
    title: "The Kunoichi",
    type: ["infantry", "archer"],
    hexIconKey: "art/commander/hex/mochizuki_chiyome",
    hexLockedKey: "art/commander/hex/mochizuki_chiyome_locked",
    backgroundIllustrationKey: "art/commander/background/mochizuki_chiyome",
    marchIconKey: "art/commander/march/mochizuki_chiyome",
    marchConfirmKey: "art/commander/march/mochizuki_chiyome_confirm",
    selectionCardKey: "art/commander/selection_card/mochizuki_chiyome",
    strength: 4,
    dexterity: 11,
    intelligence: 7,
    siege: 4,
    leadership: 5,
    agility: 9,
    specializations: ["slayer", "skill", "hybrid"],
    rarity: "legendary",
    marchSpeedMultiplier: 1.0,
    nativeSkill: "Overdose",
    secondarySkill: "A Thousand Cuts",
    unlockMedalKey: "mochizuki_chiyome_medal",
  },
  {
    name: "Cleopatra",
    title: "The Last Pharaoh",
    type: ["archer"],
    hexIconKey: "art/commander/hex/cleopatra",
    hexLockedKey: "art/commander/hex/cleopatra_locked",
    backgroundIllustrationKey: "art/commander/background/cleopatra",
    marchIconKey: "art/commander/march/cleopatra",
    marchConfirmKey: "art/commander/march/cleopatra_confirm",
    selectionCardKey: "art/commander/selection_card/cleopatra",
    strength: 4,
    dexterity: 7,
    intelligence: 13,
    siege: 4,
    leadership: 8,
    agility: 8,
    specializations: ["support", "buff", "gathering"],
    rarity: "legendary",
    marchSpeedMultiplier: 1.0,
    nativeSkill: "Bounty Of The Nile",
    secondarySkill: "Serpent's Blessing",
    unlockMedalKey: "cleopatra_medal",
  },
  {
    name: "Guinevere",
    title: "The Lady Of The Lake",
    type: ["archer"],
    hexIconKey: "art/commander/hex/guinevere",
    hexLockedKey: "art/commander/hex/guinevere_locked",
    backgroundIllustrationKey: "art/commander/background/guinevere",
    marchIconKey: "art/commander/march/guinevere",
    marchConfirmKey: "art/commander/march/guinevere_confirm",
    selectionCardKey: "art/commander/selection_card/guinevere",
    strength: 4,
    dexterity: 7,
    intelligence: 13,
    siege: 4,
    leadership: 8,
    agility: 8,
    specializations: ["support", "buff", "gathering"],
    rarity: "epic",
    marchSpeedMultiplier: 1.0,
    nativeSkill: "Sovereign Grace",
    secondarySkill: "Courtly Benediction",
    unlockMedalKey: "guinevere_medal",
  },
  {
    name: "Alexander",
    title: "The Great",
    type: ["cavalry"],
    hexIconKey: "art/commander/hex/alexander",
    hexLockedKey: "art/commander/hex/alexander_locked",
    backgroundIllustrationKey: "art/commander/background/alexander",
    marchIconKey: "art/commander/march/alexander",
    marchConfirmKey: "art/commander/march/alexander_confirm",
    selectionCardKey: "art/commander/selection_card/alexander",
    strength: 11,
    dexterity: 9,
    intelligence: 6,
    siege: 3,
    leadership: 9,
    agility: 12,
    specializations: ["dps", "skill", "conquest"],
    rarity: "legendary",
    marchSpeedMultiplier: 1.0,
    nativeSkill: "Companion's Charge",
    secondarySkill: "Hammer's Momentum",
    unlockMedalKey: "alexander_medal",
  },
];

export async function seedStaticCommanders(db: DB) {
  const existing = await db.select().from(commanders).limit(1);
  if (existing.length > 0) return;

  await db.transaction(async (tx) => {
    for (const { unlockMedalKey, ...commanderData } of STATIC_COMMANDERS) {
      const [medal] = await tx
        .select({ id: items.id })
        .from(items)
        .where(eq(items.key, unlockMedalKey))
        .limit(1);
      if (!medal) {
        throw new Error(
          `Missing unlock medal "${unlockMedalKey}" for ${commanderData.name} — seed items first`,
        );
      }

      const [inserted] = await tx
        .insert(commanders)
        .values({ ...commanderData, medalItemId: medal.id })
        .returning({ id: commanders.id });

      if (!inserted) {
        throw new Error(`Failed to insert commander: ${commanderData.name}`);
      }

      await attachSkillToCommander(
        tx,
        [
          { name: commanderData.nativeSkill, slotType: "native" },
          { name: commanderData.secondarySkill, slotType: "secondary" },
        ],
        inserted.id,
      );

      await attachTalentTreesToCommander(
        tx,
        commanderData.name,
        inserted.id,
        commanderData.specializations,
      );
    }
  });
}

export async function getCommander(db: DB, name: string) {
  return await db.query.commanders.findFirst({
    where: eq(commanders.name, name),
    columns: {
      id: true,
    },
  });
}
