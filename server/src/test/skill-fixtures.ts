import { STATIC_SKILLS } from "../db/seeds/skill-seed.seed.js";
import type { EquippedSkill } from "../services/skill-effect.js";

export const BALDWIN_ATTRIBUTES = {
  strength: 11,
  dexterity: 3,
  agility: 6,
  intelligence: 9,
  siege: 2,
  leadership: 13,
};

export function equippedFixture(
  name: string,
  options: { level?: number; attributes?: Record<string, number> } = {},
): EquippedSkill {
  const staticSkill = STATIC_SKILLS.find((skill) => skill.name === name);
  if (!staticSkill) throw new Error(`no seeded skill "${name}"`);

  return {
    skillId: `skill_${name}`,
    name: staticSkill.name,
    type: staticSkill.type,
    targetType: staticSkill.targetType,
    rageRequirement: staticSkill.rageRequirement ?? 0,
    animationKey: staticSkill.defaultAnimationKey,
    iconKey: staticSkill.iconKey,
    level: options.level ?? 1,
    effects: [...staticSkill.effects],
    attributes: options.attributes ?? BALDWIN_ATTRIBUTES,
  };
}
