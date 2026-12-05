import { describe, expect, it } from "vitest";
import { BATTLE_CONFIG } from "../config/battle.config.js";
import {
  BattleChronicle,
  referencedSkills,
  renderChronicle,
  renderPreparations,
  statLabel,
  type ChronicleSkill,
  type ChronicleViewer,
} from "./battle-chronicle.js";

const TICKS_PER_SECOND = Math.round(1 / BATTLE_CONFIG.TICK_SECONDS);

function turnAt(second: number, tick = 0): number {
  return second * TICKS_PER_SECOND + 1 + tick;
}

function plain(lines: string[]): string[] {
  return lines.map((line) => line.replace(/<[^>]+>/g, ""));
}

function skillRef(name: string, level = 1): ChronicleSkill {
  return { skillId: `id-${name}`, name, level };
}

const names: Record<string, string> = {
  mine: "Cleopatra",
  ally: "Baldwin",
  foe: "Orc Raiders",
  stranger: "Far Away",
};

const viewer: ChronicleViewer = {
  armyId: "mine",
  nameOf: (armyId) => names[armyId] ?? "Unknown",
  isEnemy: (armyId) => armyId === "foe" || armyId === "stranger",
};

function hit(
  overrides: Partial<{
    skill: ChronicleSkill | null;
    dot: "poison" | "bleed" | "burn" | null;
    damage: number;
    absorbed: number;
    killed: number;
    wounded: number;
    remaining: number;
  }> = {},
) {
  return {
    skill: overrides.skill ?? null,
    damageType: "normal" as const,
    dot: overrides.dot ?? null,
    damage: overrides.damage ?? 100,
    absorbed: overrides.absorbed ?? 0,
    killed: overrides.killed ?? 1,
    wounded: overrides.wounded ?? 2,
    remaining: overrides.remaining ?? 900,
  };
}

describe("battle chronicle", () => {
  it("merges a second's plain attacks into one line and keeps the last remaining count", () => {
    const chronicle = new BattleChronicle();
    chronicle.damage(turnAt(3, 0), "foe", "mine", hit({ remaining: 950 }));
    chronicle.damage(turnAt(3, 2), "foe", "mine", hit({ remaining: 940 }));

    expect(plain(renderChronicle(chronicle, viewer))).toEqual([
      "0:03",
      "  Cleopatra suffered 200 Physical Damage from Orc Raiders, lost 2 killed / 4 wounded (940 remaining)",
    ]);
  });

  it("keeps attacks, skills and damage over time on separate lines", () => {
    const grace = skillRef("Sovereign Grace");
    const chronicle = new BattleChronicle();
    chronicle.cast(turnAt(1), "mine", grace, "foe");
    chronicle.damage(turnAt(1), "mine", "foe", hit({ skill: grace }));
    chronicle.damage(
      turnAt(1),
      "mine",
      "foe",
      hit({ dot: "poison", killed: 0, wounded: 0 }),
    );
    chronicle.damage(turnAt(1), "mine", "foe", hit());

    expect(plain(renderChronicle(chronicle, viewer))).toEqual([
      "0:01",
      "  Cleopatra casts [Sovereign Grace] on Orc Raiders",
      "  Orc Raiders suffered 100 Physical Damage from Cleopatra's [Sovereign Grace], lost 1 killed / 2 wounded (900 remaining)",
      "  Orc Raiders suffered 100 Poison Damage from Cleopatra (900 remaining)",
      "  Orc Raiders suffered 100 Physical Damage from Cleopatra, lost 1 killed / 2 wounded (900 remaining)",
    ]);
  });

  it("shows one end-of-second remaining count across that second's lines", () => {
    const chronicle = new BattleChronicle();
    chronicle.damage(turnAt(4, 0), "foe", "mine", hit({ remaining: 800 }));
    chronicle.damage(
      turnAt(4, 1),
      "foe",
      "mine",
      hit({ skill: skillRef("Cleave"), remaining: 500 }),
    );
    chronicle.damage(turnAt(4, 2), "foe", "mine", hit({ remaining: 450 }));

    const lines = plain(renderChronicle(chronicle, viewer));
    expect(
      lines.slice(1).every((line) => line.endsWith("(450 remaining)")),
    ).toBe(true);
  });

  it("lets a later heal in the same second raise the remaining count", () => {
    const opponents: Record<string, string[]> = {
      mine: ["foe"],
      foe: ["mine"],
    };
    const chronicle = new BattleChronicle((armyId) => opponents[armyId] ?? []);
    chronicle.damage(turnAt(5, 0), "foe", "mine", hit({ remaining: 450 }));
    chronicle.heal(
      turnAt(5, 2),
      "ally",
      "mine",
      skillRef("Courtly Benediction"),
      30,
      480,
    );

    expect(plain(renderChronicle(chronicle, viewer))[1]).toContain(
      "(480 remaining)",
    );
  });

  it("keeps an early army's report even when the battle runs long", () => {
    const chronicle = new BattleChronicle();
    chronicle.damage(turnAt(0), "foe", "mine", hit());
    for (let second = 1; second < 400; second++)
      for (let tick = 0; tick < TICKS_PER_SECOND; tick++)
        chronicle.cast(
          turnAt(second, tick),
          "foe",
          skillRef("Spam"),
          "stranger",
        );

    const lines = plain(renderChronicle(chronicle, viewer));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("Cleopatra suffered");
  });

  it("reports shield-absorbed damage separately from damage suffered", () => {
    const chronicle = new BattleChronicle();
    chronicle.damage(
      turnAt(0),
      "foe",
      "mine",
      hit({ damage: 0, absorbed: 608, killed: 0, wounded: 0, remaining: 1000 }),
    );

    expect(plain(renderChronicle(chronicle, viewer))[1]).toBe(
      "  Cleopatra suffered 0 Physical Damage from Orc Raiders (608 absorbed) (1,000 remaining)",
    );
  });

  it("describes statuses, buffs, heals and shields", () => {
    const benediction = skillRef("Courtly Benediction");
    const chronicle = new BattleChronicle();
    chronicle.status(
      turnAt(2),
      "mine",
      skillRef("Serpent's Blessing"),
      "foe",
      "poison",
      6,
    );
    chronicle.stat(turnAt(2), "ally", benediction, "mine", "attack", 12.5, 8);
    chronicle.heal(turnAt(2), "ally", "mine", benediction, 30, 930);
    chronicle.heal(turnAt(2, 1), "ally", "mine", benediction, 12, 942);
    chronicle.shield(turnAt(2), "mine", skillRef("Aegis"), "mine", 400);

    expect(plain(renderChronicle(chronicle, viewer))).toEqual([
      "0:02",
      "  Orc Raiders is poisoned by Cleopatra's [Serpent's Blessing] for 6s",
      "  Baldwin's [Courtly Benediction] gives Cleopatra Attack +12.5% for 8s",
      "  Cleopatra recovers 42 troops from Baldwin's [Courtly Benediction]",
      "  Cleopatra's [Aegis] shields Cleopatra for 400",
    ]);
  });

  it("wraps each skill name in a tappable link keyed by skill and level", () => {
    const chronicle = new BattleChronicle();
    chronicle.cast(turnAt(0), "mine", skillRef("Sovereign Grace", 3), "foe");

    expect(renderChronicle(chronicle, viewer)[1]).toContain(
      '<link="skill:id-Sovereign Grace:3">',
    );
  });

  it("lists the skills the viewer's report links to", () => {
    const chronicle = new BattleChronicle();
    chronicle.cast(turnAt(0), "mine", skillRef("Sovereign Grace", 3), "foe");
    chronicle.damage(
      turnAt(0),
      "foe",
      "mine",
      hit({ skill: skillRef("Cleave", 2) }),
    );
    chronicle.cast(turnAt(0), "stranger", skillRef("Far Spell"), "foe");
    chronicle.prepare({
      armyId: "foe",
      bonuses: [
        { skill: skillRef("Iron Hide", 4), stat: "defense", percent: 5 },
      ],
    });

    expect(
      referencedSkills(chronicle, viewer)
        .map((skill) => `${skill.name}:${skill.level}`)
        .sort(),
    ).toEqual(["Cleave:2", "Iron Hide:4", "Sovereign Grace:3"]);
  });

  it("shows only what touches the viewer's army", () => {
    const chronicle = new BattleChronicle();
    chronicle.damage(turnAt(0), "foe", "stranger", hit());
    chronicle.cast(turnAt(0), "stranger", skillRef("Far Spell"), "foe");
    chronicle.damage(turnAt(0), "foe", "mine", hit());

    const lines = plain(renderChronicle(chronicle, viewer));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("Cleopatra suffered");
  });

  it("colours names by side", () => {
    const chronicle = new BattleChronicle();
    chronicle.damage(turnAt(0), "foe", "mine", hit());

    const line = renderChronicle(chronicle, viewer)[1]!;
    expect(line).toContain("<color=#7BD88F>Cleopatra</color>");
    expect(line).toContain("<color=#FF6B6B>Orc Raiders</color>");
  });

  it("reports every second of a long fight in full", () => {
    const chronicle = new BattleChronicle();
    for (let second = 0; second < 600; second++)
      chronicle.damage(turnAt(second), "foe", "mine", hit());

    const lines = plain(renderChronicle(chronicle, viewer));
    expect(lines).toHaveLength(1200);
    expect(lines[0]).toBe("0:00");
    expect(lines.at(-2)).toBe("9:59");
  });

  it("lists preparations only for armies that touched the viewer", () => {
    const chronicle = new BattleChronicle();
    chronicle.prepare({
      armyId: "mine",
      bonuses: [
        { skill: skillRef("Bounty Of The Nile"), stat: "attack", percent: 9.3 },
      ],
    });
    chronicle.prepare({
      armyId: "stranger",
      bonuses: [{ skill: skillRef("Far Aura"), stat: "defense", percent: 5 }],
    });
    chronicle.prepare({
      armyId: "mine",
      bonuses: [{ skill: skillRef("Duplicate"), stat: "attack", percent: 99 }],
    });

    expect(plain(renderPreparations(chronicle, viewer))).toEqual([
      "  Cleopatra's [Bounty Of The Nile]: Attack +9.3%",
    ]);
  });

  it("logs every repeat of an effect in a second as a count, not a dropped line", () => {
    const venom = skillRef("Venomed Edge");
    const chronicle = new BattleChronicle();
    for (let tick = 0; tick < 3; tick++)
      chronicle.status(turnAt(6, tick), "mine", venom, "foe", "poison", 6);

    expect(plain(renderChronicle(chronicle, viewer))[1]).toBe(
      "  Orc Raiders is poisoned by Cleopatra's [Venomed Edge] for 6s ×3",
    );
  });

  it("logs rage, fading passives and guaranteed crit windows", () => {
    const chronicle = new BattleChronicle();
    chronicle.rage(turnAt(1), "ally", skillRef("Sovereign Grace"), "mine", 200);
    chronicle.deactivate(turnAt(1), "mine", skillRef("Crown of Thorns"));
    chronicle.critWindow(turnAt(1), "mine", skillRef("Deadeye"), 5);

    expect(plain(renderChronicle(chronicle, viewer)).slice(1)).toEqual([
      "  Cleopatra gains 200 Rage from Baldwin's [Sovereign Grace]",
      "  Cleopatra's [Crown of Thorns] fades",
      "  Cleopatra's [Deadeye] makes their casts critical for 5s",
    ]);
  });

  it("shows an opponent joining and falling in the viewer's report", () => {
    const chronicle = new BattleChronicle();
    chronicle.lifecycle(turnAt(0), "foe", "joined", ["mine"]);
    chronicle.lifecycle(turnAt(9), "foe", "defeated", ["mine"]);
    chronicle.lifecycle(turnAt(9), "stranger", "evaded", []);

    expect(plain(renderChronicle(chronicle, viewer))).toEqual([
      "0:00",
      "  Orc Raiders joins the battle",
      "0:09",
      "  Orc Raiders is defeated",
    ]);
  });

  it("logs close combat, formations and swing outcomes", () => {
    const chronicle = new BattleChronicle();
    chronicle.melee(turnAt(2), "mine", true);
    chronicle.formation(turnAt(2), "mine", "spear_wall", "formed", ["foe"]);
    chronicle.damage(
      turnAt(2),
      "foe",
      "mine",
      hit({ ...{}, killed: 0, wounded: 0 }),
    );
    chronicle.damage(turnAt(2, 1), "foe", "mine", {
      ...hit({ damage: 0, killed: 0, wounded: 0 }),
      crits: 2,
      dodged: 3,
      blocked: 1,
    });

    expect(plain(renderChronicle(chronicle, viewer)).slice(1)).toEqual([
      "  Cleopatra is locked in close combat: Movement Speed -15%",
      "  Cleopatra forms a Spear Wall",
      "  Cleopatra suffered 100 Physical Damage from Orc Raiders (2 crits, 3 dodged, 1 blocked) (900 remaining)",
    ]);
  });

  it("shows an opponent's own effects to everyone fighting it", () => {
    const opponents: Record<string, string[]> = {
      foe: ["mine"],
      mine: ["foe"],
    };
    const chronicle = new BattleChronicle((armyId) => opponents[armyId] ?? []);
    chronicle.heal(turnAt(0), "foe", "foe", skillRef("Second Wind"), 40, 1000);

    expect(plain(renderChronicle(chronicle, viewer))[1]).toBe(
      "  Orc Raiders recovers 40 troops from Orc Raiders's [Second Wind]",
    );
  });

  it("only merges hits into an entry while its audience is unchanged", () => {
    const opponents: Record<string, string[]> = { mine: ["foe", "ally"] };
    const chronicle = new BattleChronicle((armyId) => opponents[armyId] ?? []);
    chronicle.damage(turnAt(2, 0), "mine", "foe", hit({ damage: 10 }));
    opponents.mine = ["foe", "stranger"];
    chronicle.damage(turnAt(2, 1), "mine", "foe", hit({ damage: 10 }));

    const damageSeenBy = (armyId: string) =>
      chronicle
        .entriesFor(armyId)
        .map((entry) => (entry.kind === "damage" ? entry.damage : 0));
    expect(damageSeenBy("ally")).toEqual([10]);
    expect(damageSeenBy("stranger")).toEqual([10]);
    expect(damageSeenBy("mine")).toEqual([10, 10]);
  });

  it("does not update a departed witness's survivor count", () => {
    const opponents: Record<string, string[]> = { mine: ["foe", "ally"] };
    const chronicle = new BattleChronicle((armyId) => opponents[armyId] ?? []);
    chronicle.damage(turnAt(2, 0), "mine", "foe", hit({ remaining: 90 }));
    opponents.mine = ["foe"];
    chronicle.damage(turnAt(2, 1), "mine", "foe", hit({ remaining: 80 }));

    const remainingSeenBy = (armyId: string) =>
      chronicle
        .entriesFor(armyId)
        .map((entry) => (entry.kind === "damage" ? entry.remaining : 0));
    expect(remainingSeenBy("ally")).toEqual([90]);
    expect(remainingSeenBy("mine")).toEqual([90, 80]);
  });

  it("keeps both melee transitions inside one second, in order", () => {
    const chronicle = new BattleChronicle();
    chronicle.melee(turnAt(5, 0), "mine", true);
    chronicle.lifecycle(turnAt(5, 1), "foe", "defeated", ["mine"]);
    chronicle.melee(turnAt(5, 1), "mine", false);

    const lines = plain(renderChronicle(chronicle, viewer)).slice(1);
    expect(lines[0]).toContain("Cleopatra is locked in close combat");
    expect(lines[1]).toContain("Orc Raiders");
    expect(lines[2]).toBe("  Cleopatra breaks out of close combat");
  });

  it("logs break-offs, interruptions, pinned attackers and pursuit", () => {
    const chronicle = new BattleChronicle();
    chronicle.breakOff(turnAt(3), "mine", "foe");
    chronicle.interrupted(
      turnAt(3),
      "mine",
      skillRef("Sovereign Grace"),
      "silenced",
    );
    chronicle.suppressed(turnAt(3, 0), "mine", "stunned");
    chronicle.suppressed(turnAt(3, 1), "mine", "stunned");
    chronicle.pursue(turnAt(3), "foe", "mine");

    expect(plain(renderChronicle(chronicle, viewer)).slice(1)).toEqual([
      "  Cleopatra breaks off from Orc Raiders",
      "  Cleopatra's [Sovereign Grace] is interrupted (silenced)",
      "  Cleopatra cannot attack (stunned)",
      "  Orc Raiders pursues Cleopatra",
    ]);
  });

  it("logs statuses, buffs and shields wearing off", () => {
    const chronicle = new BattleChronicle();
    chronicle.expired(turnAt(4), "mine", { kind: "status", status: "stun" });
    chronicle.expired(turnAt(4), "mine", {
      kind: "modifier",
      skill: skillRef("Serpent's Blessing"),
      stat: "attack",
      percent: 12,
    });
    chronicle.expired(turnAt(4), "mine", { kind: "shield" });

    expect(plain(renderChronicle(chronicle, viewer)).slice(1)).toEqual([
      "  Cleopatra is no longer stunned",
      "  Cleopatra's Attack +12% from [Serpent's Blessing] wears off",
      "  Cleopatra's shield fades",
    ]);
  });

  it("turns stat keys into readable labels", () => {
    expect(statLabel("damageTaken")).toBe("Damage Taken");
    expect(statLabel("infantryAttack")).toBe("Infantry Attack");
    expect(statLabel("attack")).toBe("Attack");
  });
});
