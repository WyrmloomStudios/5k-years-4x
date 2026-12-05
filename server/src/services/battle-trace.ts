import type { ValueFormula } from "../db/schema.js";
import type { AttributeValues } from "./skill-effect.js";

let enabled =
  process.env.BATTLE_TRACE === "true" || process.env.BATTLE_TRACE === "1";

export function setBattleTrace(value: boolean): void {
  enabled = value;
}

export function battleTraceEnabled(): boolean {
  return enabled;
}

export function battleTrace(
  battleId: string,
  turn: number,
  line: string,
): void {
  if (!enabled) return;
  console.log(`[BattleTrace ${battleId.slice(0, 8)} t${turn}] ${line}`);
}

export function num(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Number(value.toFixed(digits));
  return String(rounded);
}

export function pct(fraction: number): string {
  return `${num(fraction * 100, 1)}%`;
}

export function armyLabel(army: {
  id: string;
  marchId?: string;
  npcId?: string;
}): string {
  const kind = army.marchId ? "march" : army.npcId ? "npc" : "army";
  return `${kind}:${army.id.slice(0, 8)}`;
}

export function describeFormula(
  formula: ValueFormula | null,
  level: number,
  attributes: AttributeValues = {},
): string {
  if (!formula) return "0";
  const steps = Math.max(0, level - 1);
  const curve = formula.curve;
  let curveText: string;
  let curveValue: number;
  switch (curve.type) {
    case "geometric":
      curveText = `${num(curve.base)}×${num(curve.factor)}^${steps}`;
      curveValue = curve.base * curve.factor ** steps;
      break;
    case "table": {
      const index = Math.min(Math.max(level - 1, 0), curve.values.length - 1);
      curveValue = curve.values.length > 0 ? curve.values[index]! : 0;
      curveText = `table[L${level}]=${num(curveValue)}`;
      break;
    }
    default:
      curveText =
        curve.step !== 0
          ? `${num(curve.base)}+${num(curve.step)}×${steps}`
          : num(curve.base);
      curveValue = curve.base + curve.step * steps;
  }

  let attributeText = "";
  let attributeValue = 0;
  for (const entry of formula.attributes ?? []) {
    const value = attributes[entry.attribute] ?? 0;
    attributeValue += entry.coefficient * value;
    attributeText += ` +${num(entry.coefficient)}×${entry.attribute}(${num(value)})`;
  }

  const total =
    curve.type === "geometric"
      ? (curve.base + attributeValue) * curve.factor ** steps
      : curveValue + attributeValue;
  return `[${curveText}${attributeText} = ${num(total)}]`;
}
