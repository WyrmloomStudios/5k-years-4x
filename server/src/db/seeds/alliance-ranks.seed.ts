import { sql } from "drizzle-orm";
import type { DB } from "../index.js";
import { allianceRankEnum, allianceRanks } from "../schema.js";

export type AllianceRank = (typeof allianceRankEnum.enumValues)[number];

export interface AllianceRankDefinition {
  rank: AllianceRank;
  name: string;
  level: number;
  isOffice: boolean;
  canInvite: boolean;
  canKick: boolean;
  canPromote: boolean;
  canEditSettings: boolean;
  canManageDiplomacy: boolean;
  canBuild: boolean;
}

export const ALLIANCE_RANKS: readonly AllianceRankDefinition[] = [
  {
    rank: "leader",
    name: "Leader",
    level: 6,
    isOffice: true,
    canInvite: true,
    canKick: true,
    canPromote: true,
    canEditSettings: true,
    canManageDiplomacy: true,
    canBuild: true,
  },
  {
    rank: "marshal",
    name: "Marshal",
    level: 5,
    isOffice: true,
    canInvite: true,
    canKick: true,
    canPromote: true,
    canEditSettings: true,
    canManageDiplomacy: false,
    canBuild: true,
  },
  {
    rank: "diplomat",
    name: "Diplomat",
    level: 5,
    isOffice: true,
    canInvite: true,
    canKick: false,
    canPromote: false,
    canEditSettings: false,
    canManageDiplomacy: true,
    canBuild: true,
  },
  {
    rank: "warlord",
    name: "Warlord",
    level: 5,
    isOffice: true,
    canInvite: true,
    canKick: true,
    canPromote: false,
    canEditSettings: false,
    canManageDiplomacy: false,
    canBuild: true,
  },
  {
    rank: "chancellor",
    name: "Chancellor",
    level: 5,
    isOffice: true,
    canInvite: true,
    canKick: true,
    canPromote: false,
    canEditSettings: true,
    canManageDiplomacy: false,
    canBuild: true,
  },
  {
    rank: "r4",
    name: "R4",
    level: 4,
    isOffice: false,
    canInvite: true,
    canKick: false,
    canPromote: false,
    canEditSettings: false,
    canManageDiplomacy: false,
    canBuild: true,
  },
  {
    rank: "r3",
    name: "R3",
    level: 3,
    isOffice: false,
    canInvite: true,
    canKick: false,
    canPromote: false,
    canEditSettings: false,
    canManageDiplomacy: false,
    canBuild: false,
  },
  {
    rank: "r2",
    name: "R2",
    level: 2,
    isOffice: false,
    canInvite: false,
    canKick: false,
    canPromote: false,
    canEditSettings: false,
    canManageDiplomacy: false,
    canBuild: false,
  },
  {
    rank: "r1",
    name: "R1",
    level: 1,
    isOffice: false,
    canInvite: false,
    canKick: false,
    canPromote: false,
    canEditSettings: false,
    canManageDiplomacy: false,
    canBuild: false,
  },
];

const rankDefinitionsByRank = new Map<AllianceRank, AllianceRankDefinition>(
  ALLIANCE_RANKS.map((definition) => [definition.rank, definition]),
);

export function getRankDefinition(rank: AllianceRank): AllianceRankDefinition {
  const definition = rankDefinitionsByRank.get(rank);
  if (!definition) throw new Error(`UNKNOWN_ALLIANCE_RANK:${rank}`);
  return definition;
}

export const TOP_NON_OFFICE_RANK: AllianceRank = "r4";

export async function seedAllianceRanks(db: DB) {
  await db
    .insert(allianceRanks)
    .values([...ALLIANCE_RANKS])
    .onConflictDoUpdate({
      target: allianceRanks.rank,
      set: {
        name: sql`excluded.name`,
        level: sql`excluded.level`,
        isOffice: sql`excluded.is_office`,
        canInvite: sql`excluded.can_invite`,
        canKick: sql`excluded.can_kick`,
        canPromote: sql`excluded.can_promote`,
        canEditSettings: sql`excluded.can_edit_settings`,
        canManageDiplomacy: sql`excluded.can_manage_diplomacy`,
        canBuild: sql`excluded.can_build`,
      },
    });
}
