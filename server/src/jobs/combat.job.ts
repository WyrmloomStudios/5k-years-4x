import {
  engageMarchWithMarch,
  engageMarchWithNpc,
} from "../services/battle.service.js";

export interface CombatContactInput {
  attackerMarchId: string;
  defenderMarchId: string;
  attackerKingdomId: string;
  defenderKingdomId: string;
  contactX: number;
  contactY: number;
}

export async function handleOpenFieldContact(input: CombatContactInput) {
  console.log(
    `[CombatJob] Open-field contact: march ${input.attackerMarchId} ` +
      `(kingdom ${input.attackerKingdomId}) caught march ${input.defenderMarchId} ` +
      `(kingdom ${input.defenderKingdomId}) at (${input.contactX.toFixed(2)}, ` +
      `${input.contactY.toFixed(2)})`,
  );

  await engageMarchWithMarch({
    attackerMarchId: input.attackerMarchId,
    defenderMarchId: input.defenderMarchId,
  });
}

export interface NpcContactInput {
  attackerMarchId: string;
  attackerKingdomId: string;
  npcId: string;
  contactX: number;
  contactY: number;
}

export async function handleNpcContact(
  input: NpcContactInput,
): Promise<string | null> {
  console.log(
    `[CombatJob] NPC contact: march ${input.attackerMarchId} ` +
      `(kingdom ${input.attackerKingdomId}) engaged NPC ${input.npcId} at ` +
      `(${input.contactX.toFixed(2)}, ${input.contactY.toFixed(2)})`,
  );

  return engageMarchWithNpc({
    marchId: input.attackerMarchId,
    npcId: input.npcId,
  });
}
