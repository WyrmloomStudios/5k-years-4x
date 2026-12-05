import { beforeEach, describe, expect, it } from "vitest";
import {
  commanders,
  kingdomCommanders,
  kingdomCommanderSkills,
  skills,
} from "../db/schema.js";
import { createKingdom, testDb } from "../test/db.js";
import { commanderKit } from "./skill-effect.js";

let seq = 0;

async function createSkill(name: string, type: "active" | "passive") {
  const [row] = await testDb
    .insert(skills)
    .values({
      name: `${name} ${++seq}_${Date.now()}`.slice(0, 64),
      type,
      iconKey: "x",
      descriptionTemplate: "x",
      effects: [],
    })
    .returning({ id: skills.id });
  return row!.id;
}

async function createCommander() {
  const [row] = await testDb
    .insert(commanders)
    .values({
      name: `Kit Test Cmdr ${++seq}_${Date.now()}`,
      type: ["infantry"],
      hexIconKey: "x",
      hexLockedKey: "x",
      backgroundIllustrationKey: "x",
      marchIconKey: "x",
      marchConfirmKey: "x",
      selectionCardKey: "x",
      specializations: [],
      strength: 1,
      dexterity: 1,
      agility: 1,
      intelligence: 1,
      siege: 1,
      leadership: 1,
    })
    .returning({ id: commanders.id });
  return row!.id;
}

async function ownedCommander(kingdomId: string) {
  const commanderId = await createCommander();
  const [owned] = await testDb
    .insert(kingdomCommanders)
    .values({ kingdomId, commanderId, marchIconKey: "x" })
    .returning({ id: kingdomCommanders.id });
  const native = await createSkill("Native", "active");
  const secondary = await createSkill("Secondary", "passive");
  const custom = await createSkill("Custom", "active");
  await testDb.insert(kingdomCommanderSkills).values([
    {
      kingdomCommanderId: owned!.id,
      skillId: native,
      slotType: "native",
      slotNumber: 1,
    },
    {
      kingdomCommanderId: owned!.id,
      skillId: secondary,
      slotType: "secondary",
      slotNumber: 2,
    },
    {
      kingdomCommanderId: owned!.id,
      skillId: custom,
      slotType: "custom",
      slotNumber: 1,
    },
  ]);
  return { commanderId, native, secondary, custom };
}

describe("commanderKit equipped skills", () => {
  let kingdomId: string;
  let lead: Awaited<ReturnType<typeof ownedCommander>>;
  let lieutenant: Awaited<ReturnType<typeof ownedCommander>>;

  beforeEach(async () => {
    kingdomId = (await createKingdom()).id;
    lead = await ownedCommander(kingdomId);
    lieutenant = await ownedCommander(kingdomId);
  });

  it("takes the commander's whole kit", async () => {
    const kit = await commanderKit(testDb as any, kingdomId, {
      commanderId: lead.commanderId,
    });
    expect(kit.map((skill) => skill.skillId).sort()).toEqual(
      [lead.native, lead.secondary, lead.custom].sort(),
    );
  });

  it("takes only the lieutenant's secondary skill", async () => {
    const kit = await commanderKit(testDb as any, kingdomId, {
      commanderId: lead.commanderId,
      lieutenantId: lieutenant.commanderId,
    });
    expect(kit.map((skill) => skill.skillId).sort()).toEqual(
      [lead.native, lead.secondary, lead.custom, lieutenant.secondary].sort(),
    );
  });

  it("is empty without leadership", async () => {
    expect(await commanderKit(testDb as any, kingdomId, {})).toEqual([]);
  });
});
