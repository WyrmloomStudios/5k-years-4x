import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  allianceMembers,
  alliances,
  items,
  kingdomCommanders,
  kingdoms,
  marches,
  npcs,
  players,
  skills,
} from "../db/schema.js";
import { MailService } from "./mail.service.js";
import { BATTLE_CONFIG } from "../config/battle.config.js";
import {
  paintArmyName,
  paintCount,
  referencedSkills,
  renderChronicle,
  renderPreparations,
  skillLinkKey,
  type ChronicleSkill,
  type ChronicleViewer,
} from "./battle-chronicle.js";
import { areHostile } from "./battle.service.js";
import type {
  BattleArmy,
  BattleState,
  CommanderXpAward,
} from "./battle.service.js";

export function battleSeconds(totalTurns: number): number {
  return Math.max(1, Math.round(totalTurns * BATTLE_CONFIG.TICK_SECONDS));
}

export interface BattleMailTroopGroup {
  troopId: string;
  name: string;
  type: string;
  startingHealthy: number;
  startingWounded: number;
  healthyRemaining: number;
  woundedRemaining: number;
  dead: number;
}

export interface BattleMailCommander {
  name: string;
  level: number;
  iconKey: string;
}

export interface BattleMailBuff {
  skill: ChronicleSkill;
  stat: string;
  percent: number;
}

export interface BattleMailArmySummary {
  armyId: string;
  marchId?: string;
  kingdomId?: string;
  kingdomName?: string;
  ownerName?: string;
  allianceTag?: string;
  npcId?: string;
  npcName?: string;
  npcLevel?: number;
  npcPortraitKey?: string;
  position?: { x: number; y: number };
  won: boolean;
  commanders: BattleMailCommander[];
  powerBefore: number;
  powerAfter: number;
  troops: number;
  healed: number;
  deaths: number;
  wounded: number;
  remaining: number;
  kills: number;
  woundedDealt: number;
  troopGroups: BattleMailTroopGroup[];
  buffs: BattleMailBuff[];
}

type KingdomIdentity = {
  kingdomName: string;
  ownerName: string;
  allianceTag: string | null;
};

type NpcIdentity = { name: string; level: number; portraitKey: string };

export async function sendBattleReportMails(
  state: BattleState,
  survivors: Set<string>,
  xpAwards: CommanderXpAward[] = [],
): Promise<void> {
  const marchArmies = state.armies.filter(
    (army): army is BattleArmy & { marchId: string; kingdomId: string } =>
      Boolean(army.marchId && army.kingdomId),
  );
  if (marchArmies.length === 0) return;

  const [commandersByMarchId, kingdomIdentityById, npcIdentityById] =
    await Promise.all([
      loadMarchCommanders(marchArmies),
      loadKingdomIdentities(state.armies),
      loadNpcIdentities(state.armies),
    ]);

  const buffsByArmyId = new Map<string, BattleMailBuff[]>();
  for (const preparation of state.chronicle.preparations)
    buffsByArmyId.set(
      preparation.armyId,
      preparation.bonuses.map((bonus) => ({
        skill: bonus.skill,
        stat: bonus.stat,
        percent: bonus.percent,
      })),
    );

  const summaries: BattleMailArmySummary[] = state.armies.map((army) =>
    summarizeArmy(army, {
      won: survivors.has(army.id),
      commanders: army.marchId
        ? (commandersByMarchId.get(army.marchId) ?? [])
        : [],
      kingdom: army.kingdomId
        ? kingdomIdentityById.get(army.kingdomId)
        : undefined,
      npc: army.npcId ? npcIdentityById.get(army.npcId) : undefined,
      position: state.lastPositionByArmyId.get(army.id),
      buffs: buffsByArmyId.get(army.id) ?? [],
    }),
  );
  const summaryByArmyId = new Map(
    summaries.map((summary) => [summary.armyId, summary]),
  );
  const armyById = new Map(state.armies.map((army) => [army.id, army]));

  const awardsByArmyId = new Map<string, CommanderXpAward[]>();
  for (const award of xpAwards) {
    const bucket = awardsByArmyId.get(award.armyId);
    if (bucket) bucket.push(award);
    else awardsByArmyId.set(award.armyId, [award]);
  }

  const endedAt = new Date().toISOString();
  const mailService = new MailService(db);
  const skillRowById = await loadSkillRows(state);
  const rewardItemByKey = await loadRewardItems(state);

  for (const army of marchArmies) {
    const ownSummary = summaryByArmyId.get(army.id)!;
    const ownAwards = awardsByArmyId.get(army.id) ?? [];
    const viewer: ChronicleViewer = {
      armyId: army.id,
      nameOf: (armyId) => {
        const summary = summaryByArmyId.get(armyId);
        return summary ? reportName(summary) : "Unknown";
      },
      isEnemy: (armyId) => {
        const other = armyById.get(armyId);
        return other !== undefined && areHostile(army, other);
      },
    };
    const opponentSummaries = summaries
      .filter((summary) => {
        const other = armyById.get(summary.armyId);
        return other !== undefined && areHostile(army, other);
      })
      .sort(
        (first, second) =>
          state.damageExchanged(army.id, second.armyId) -
          state.damageExchanged(army.id, first.armyId),
      );
    const allySummaries = summaries.filter((summary) => {
      const other = armyById.get(summary.armyId);
      return (
        other !== undefined && other.id !== army.id && !areHostile(army, other)
      );
    });

    await mailService.sendMail({
      recipientKingdomId: army.kingdomId,
      category: "war",
      title: `Battle Report — ${ownSummary.won ? "Victory" : "Defeat"}`,
      body: buildMailBody(
        ownSummary,
        opponentSummaries,
        allySummaries,
        state.currentTurn,
        ownAwards,
        viewer,
        renderPreparations(state.chronicle, viewer),
        renderChronicle(state.chronicle, viewer),
      ),
      payload: {
        kind: "battle_report",
        battleId: state.battleId,
        marchId: army.marchId,
        totalTurns: state.currentTurn,
        startedAt: state.startedAt.toISOString(),
        endedAt,
        location: state.lastPositionByArmyId.get(army.id) ?? null,
        viewerArmyId: army.id,
        opponentArmyIds: opponentSummaries.map((summary) => summary.armyId),
        allyArmyIds: allySummaries.map((summary) => summary.armyId),
        armies: summaries,
        commanderXp: ownAwards,
        rewards: reportRewards(state, army.id, rewardItemByKey),
        skills: reportSkills(
          [
            ...referencedSkills(state.chronicle, viewer),
            ...summaries.flatMap((summary) =>
              summary.buffs.map((buff) => buff.skill),
            ),
          ],
          skillRowById,
        ),
      },
    });
  }
}

function summarizeArmy(
  army: BattleArmy,
  extras: {
    won: boolean;
    commanders: BattleMailCommander[];
    kingdom: KingdomIdentity | undefined;
    npc: NpcIdentity | undefined;
    position: { x: number; y: number } | undefined;
    buffs: BattleMailBuff[];
  },
): BattleMailArmySummary {
  let powerBefore = 0;
  let powerAfter = 0;
  let deaths = 0;
  let troops = 0;
  let remaining = 0;

  const troopGroups: BattleMailTroopGroup[] = army.troopGroups.map((group) => {
    const groupDead =
      group.startingHealthyCount +
      group.startingWoundedCount -
      group.healthyCount -
      group.woundedCount;
    powerBefore += group.power * group.startingHealthyCount;
    powerAfter += group.power * group.healthyCount;
    deaths += groupDead;
    troops += group.startingHealthyCount;
    remaining += group.healthyCount;

    return {
      troopId: group.troopId,
      name: group.name,
      type: group.type,
      startingHealthy: group.startingHealthyCount,
      startingWounded: group.startingWoundedCount,
      healthyRemaining: group.healthyCount,
      woundedRemaining: group.woundedCount,
      dead: groupDead,
    };
  });

  const summary: BattleMailArmySummary = {
    armyId: army.id,
    won: extras.won,
    commanders: extras.commanders,
    powerBefore,
    powerAfter,
    troops,
    healed: army.troopsHealed ?? 0,
    deaths,
    wounded: army.troopsWounded ?? 0,
    remaining,
    kills: army.killsDealt,
    woundedDealt: army.woundedDealt,
    troopGroups,
    buffs: extras.buffs,
  };
  if (army.marchId) summary.marchId = army.marchId;
  if (army.kingdomId) summary.kingdomId = army.kingdomId;
  if (extras.kingdom) {
    summary.kingdomName = extras.kingdom.kingdomName;
    if (extras.kingdom.ownerName) summary.ownerName = extras.kingdom.ownerName;
    if (extras.kingdom.allianceTag)
      summary.allianceTag = extras.kingdom.allianceTag;
  }
  if (army.npcId) summary.npcId = army.npcId;
  if (extras.npc) {
    summary.npcName = extras.npc.name;
    summary.npcLevel = extras.npc.level;
    summary.npcPortraitKey = extras.npc.portraitKey;
  }
  if (extras.position) summary.position = extras.position;
  return summary;
}

function buildMailBody(
  ownSummary: BattleMailArmySummary,
  opponentSummaries: BattleMailArmySummary[],
  allySummaries: BattleMailArmySummary[],
  totalTurns: number,
  xpAwards: CommanderXpAward[],
  viewer: ChronicleViewer,
  preparationLines: string[],
  logLines: string[],
): string {
  const opponentNames =
    opponentSummaries.map(displayName).join(", ") || "unknown forces";
  const startingTroops = ownSummary.troopGroups.reduce(
    (sum, group) => sum + group.startingHealthy + group.startingWounded,
    0,
  );
  const healthyRemaining = ownSummary.troopGroups.reduce(
    (sum, group) => sum + group.healthyRemaining,
    0,
  );

  const lines = [
    `${ownSummary.won ? "Victory" : "Defeat"} against ${opponentNames}.`,
  ];
  if (allySummaries.length > 0) {
    lines.push(
      `Fighting alongside: ${allySummaries.map(displayName).join(", ")}.`,
    );
  }

  lines.push("", sectionHeading("Formation"));
  for (const summary of [ownSummary, ...allySummaries, ...opponentSummaries]) {
    lines.push(`  ${paintArmyName(viewer, summary.armyId)} leads an army`);
    for (const group of summary.troopGroups)
      lines.push(
        `    ${group.name} × ${paintCount(group.startingHealthy + group.startingWounded)}`,
      );
  }

  if (preparationLines.length > 0)
    lines.push("", sectionHeading("Preparations"), ...preparationLines);

  if (logLines.length > 0)
    lines.push("", sectionHeading("Battle log"), ...logLines);

  lines.push(
    "",
    sectionHeading("Result"),
    `Commanders: ${ownSummary.commanders.map((commander) => commander.name).join(", ") || "none"}`,
    `Troops: ${startingTroops} marched — ${ownSummary.deaths} killed, ` +
      `${ownSummary.wounded} wounded, ${healthyRemaining} unharmed.`,
    `Enemy casualties dealt: ${ownSummary.kills} killed, ` +
      `${ownSummary.woundedDealt} wounded.`,
    `March power: ${ownSummary.powerBefore} → ${ownSummary.powerAfter}.`,
    `The battle lasted ${battleSeconds(totalTurns)} ${
      battleSeconds(totalTurns) === 1 ? "second" : "seconds"
    }.`,
  );

  for (const award of xpAwards) {
    lines.push(
      award.leveledUp
        ? `${award.name} gained ${award.gainedXp} XP and reached ` +
            `level ${award.level}.`
        : `${award.name} gained ${award.gainedXp} XP.`,
    );
  }

  return lines.join("\n");
}

type RewardItemRow = {
  key: string;
  name: string;
  description: string | null;
  iconKey: string;
  rarity: string;
};

async function loadRewardItems(
  state: BattleState,
): Promise<Map<string, RewardItemRow>> {
  const keys = new Set<string>();
  for (const rewards of state.rewardsByArmyId.values())
    for (const key of rewards.items.keys()) keys.add(key);
  if (keys.size === 0) return new Map();
  const rows = await db
    .select({
      key: items.key,
      name: items.name,
      description: items.description,
      iconKey: items.iconKey,
      rarity: items.rarity,
    })
    .from(items)
    .where(inArray(items.key, [...keys]));
  return new Map(rows.map((row) => [row.key, row]));
}

function reportRewards(
  state: BattleState,
  armyId: string,
  itemByKey: Map<string, RewardItemRow>,
): {
  items: Array<RewardItemRow & { quantity: number }>;
  resources: Array<{ resource: string; amount: number }>;
} {
  const rewards = state.rewardsByArmyId.get(armyId);
  if (!rewards) return { items: [], resources: [] };
  return {
    items: [...rewards.items].map(([key, quantity]) => ({
      ...(itemByKey.get(key) ?? {
        key,
        name: key,
        description: null,
        iconKey: "",
        rarity: "common",
      }),
      quantity,
    })),
    resources: [...rewards.resources].map(([resource, amount]) => ({
      resource,
      amount,
    })),
  };
}

type SkillRow = {
  skillId: string;
  name: string;
  type: string;
  iconKey: string;
  descriptionTemplate: string;
  effects: unknown;
  targetType: string;
  rageRequirement: number;
};

async function loadSkillRows(
  state: BattleState,
): Promise<Map<string, SkillRow>> {
  const skillIds = new Set<string>();
  for (const army of state.armies)
    for (const skill of army.skills) skillIds.add(skill.skillId);
  if (skillIds.size === 0) return new Map();
  const rows = await db
    .select({
      skillId: skills.id,
      name: skills.name,
      type: skills.type,
      iconKey: skills.iconKey,
      descriptionTemplate: skills.descriptionTemplate,
      effects: skills.effects,
      targetType: skills.targetType,
      rageRequirement: skills.rageRequirement,
    })
    .from(skills)
    .where(inArray(skills.id, [...skillIds]));
  return new Map(rows.map((row) => [row.skillId, row]));
}

function reportSkills(
  linked: ChronicleSkill[],
  skillRowById: Map<string, SkillRow>,
): Record<string, SkillRow & { level: number }> {
  const result: Record<string, SkillRow & { level: number }> = {};
  for (const skill of linked) {
    const row = skillRowById.get(skill.skillId);
    if (row) result[skillLinkKey(skill)] = { ...row, level: skill.level };
  }
  return result;
}

function sectionHeading(title: string): string {
  return `<color=#E8C46B><b>${title}</b></color>`;
}

function reportName(summary: BattleMailArmySummary): string {
  return (
    summary.commanders[0]?.name ??
    summary.npcName ??
    summary.kingdomName ??
    "Unknown"
  );
}

function displayName(summary: BattleMailArmySummary): string {
  if (summary.kingdomName) {
    return summary.ownerName
      ? `${summary.kingdomName} (${summary.ownerName})`
      : summary.kingdomName;
  }
  return (
    summary.npcName ??
    (summary.npcId ? "a neutral force" : "an unknown kingdom")
  );
}

async function loadMarchCommanders(
  armies: Array<BattleArmy & { marchId: string; kingdomId: string }>,
): Promise<Map<string, BattleMailCommander[]>> {
  if (armies.length === 0) return new Map();
  const kingdomIdByMarchId = new Map(
    armies.map((army) => [army.marchId, army.kingdomId] as const),
  );
  const rows = await db.query.marches.findMany({
    where: inArray(marches.id, [...kingdomIdByMarchId.keys()]),
    columns: { id: true },
    with: {
      commander: { columns: { id: true, name: true, marchIconKey: true } },
      lieutenant: { columns: { id: true, name: true, marchIconKey: true } },
    },
  });
  const commanderIds = rows.flatMap((row) =>
    [row.commander?.id, row.lieutenant?.id].filter(
      (commanderId): commanderId is string => Boolean(commanderId),
    ),
  );
  const levelRows =
    commanderIds.length === 0
      ? []
      : await db
          .select({
            kingdomId: kingdomCommanders.kingdomId,
            commanderId: kingdomCommanders.commanderId,
            level: kingdomCommanders.level,
          })
          .from(kingdomCommanders)
          .where(
            and(
              inArray(kingdomCommanders.kingdomId, [
                ...new Set(kingdomIdByMarchId.values()),
              ]),
              inArray(kingdomCommanders.commanderId, commanderIds),
            ),
          );
  const levelByKey = new Map(
    levelRows.map((row) => [`${row.kingdomId}:${row.commanderId}`, row.level]),
  );
  return new Map(
    rows.map((row) => {
      const kingdomId = kingdomIdByMarchId.get(row.id);
      const commanders = [row.commander, row.lieutenant]
        .filter(
          (commander): commander is NonNullable<typeof commander> =>
            commander !== null && commander !== undefined,
        )
        .map((commander) => ({
          name: commander.name,
          level: levelByKey.get(`${kingdomId}:${commander.id}`) ?? 1,
          iconKey: commander.marchIconKey,
        }));
      return [row.id, commanders];
    }),
  );
}

async function loadKingdomIdentities(
  armies: BattleArmy[],
): Promise<Map<string, KingdomIdentity>> {
  const kingdomIds = [
    ...new Set(
      armies
        .map((army) => army.kingdomId)
        .filter((kingdomId): kingdomId is string => Boolean(kingdomId)),
    ),
  ];
  if (kingdomIds.length === 0) return new Map();
  const rows = await db
    .select({
      id: kingdoms.id,
      kingdomName: kingdoms.name,
      ownerName: players.username,
      allianceTag: alliances.tag,
    })
    .from(kingdoms)
    .leftJoin(players, eq(players.id, kingdoms.playerId))
    .leftJoin(allianceMembers, eq(allianceMembers.playerId, kingdoms.playerId))
    .leftJoin(alliances, eq(alliances.id, allianceMembers.allianceId))
    .where(inArray(kingdoms.id, kingdomIds));
  return new Map(
    rows.map((row) => [
      row.id,
      {
        kingdomName: row.kingdomName,
        ownerName: row.ownerName ?? "",
        allianceTag: row.allianceTag,
      },
    ]),
  );
}

async function loadNpcIdentities(
  armies: BattleArmy[],
): Promise<Map<string, NpcIdentity>> {
  const npcIds = armies
    .map((army) => army.npcId)
    .filter((npcId): npcId is string => Boolean(npcId));
  if (npcIds.length === 0) return new Map();
  const rows = await db.query.npcs.findMany({
    where: inArray(npcs.id, npcIds),
    columns: { id: true },
    with: {
      definition: { columns: { name: true, level: true, portraitKey: true } },
    },
  });
  return new Map(
    rows.map((row) => [
      row.id,
      {
        name: row.definition.name,
        level: row.definition.level,
        portraitKey: row.definition.portraitKey,
      },
    ]),
  );
}
