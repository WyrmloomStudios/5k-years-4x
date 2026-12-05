import { and, eq, gte, lte, sql } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { battlefields } from "../db/schema.js";
import {
  BATTLEFIELD_CONFIG,
  battlefieldDecayFactor,
} from "../config/battlefield.config.js";
import { roomRegistry } from "../registry/room.registry.js";

export interface BattlefieldMixEntry {
  type: string;
  faction: string;
  tier: number;
  count: number;
}

export interface BattlefieldCellWire {
  cellX: number;
  cellY: number;
  casualties: number;
  mix: BattlefieldMixEntry[];
  lastAt: string;
}

interface PendingCell {
  cellX: number;
  cellY: number;
  casualties: number;
  mix: Map<string, number>;
}

const pendingByCell = new Map<string, PendingCell>();
let serial: Promise<unknown> = Promise.resolve();

function serialized<T>(work: () => Promise<T>): Promise<T> {
  const next = serial.then(work, work);
  serial = next.catch(() => undefined);
  return next;
}

export function cellOf(x: number, y: number): { cellX: number; cellY: number } {
  return {
    cellX: Math.floor(x / BATTLEFIELD_CONFIG.CELL_SIZE),
    cellY: Math.floor(y / BATTLEFIELD_CONFIG.CELL_SIZE),
  };
}

function mixKey(entry: {
  type: string;
  faction: string;
  tier: number;
}): string {
  return `${entry.type}|${entry.faction}|${entry.tier}`;
}

function parseMixKey(key: string): {
  type: string;
  faction: string;
  tier: number;
} {
  const [type = "", faction = "", tier = "1"] = key.split("|");
  return { type, faction, tier: Number(tier) || 1 };
}

function mergePending(
  target: Map<string, PendingCell>,
  cell: PendingCell,
): void {
  const key = `${cell.cellX},${cell.cellY}`;
  const existing = target.get(key);
  if (!existing) {
    target.set(key, cell);
    return;
  }
  existing.casualties += cell.casualties;
  for (const [entryKey, count] of cell.mix) {
    existing.mix.set(entryKey, (existing.mix.get(entryKey) ?? 0) + count);
  }
}

export function recordCasualties(
  x: number,
  y: number,
  dead: number,
  mix: Array<{ type: string; faction: string; tier: number; count: number }>,
): void {
  if (!(dead > 0)) return;
  const { cellX, cellY } = cellOf(x, y);
  const pending: PendingCell = {
    cellX,
    cellY,
    casualties: dead,
    mix: new Map(),
  };
  for (const entry of mix) {
    if (!(entry.count > 0)) continue;
    const entryKey = mixKey(entry);
    pending.mix.set(entryKey, (pending.mix.get(entryKey) ?? 0) + entry.count);
  }
  mergePending(pendingByCell, pending);
}

export function pendingCasualtyCells(): number {
  return pendingByCell.size;
}

export class BattlefieldService {
  constructor(private db: DB) {}

  flush(now: Date = new Date()): Promise<BattlefieldCellWire[]> {
    return serialized(() => this.flushNow(now));
  }

  private async flushNow(now: Date): Promise<BattlefieldCellWire[]> {
    if (pendingByCell.size === 0) return [];
    const batch = [...pendingByCell.values()];
    pendingByCell.clear();

    const changed: BattlefieldCellWire[] = [];
    for (let index = 0; index < batch.length; index++) {
      const pending = batch[index]!;
      try {
        changed.push(await this.applyPending(pending, now));
      } catch (err) {
        console.error(
          "[Battlefield] cell write failed; casualties kept for the next flush",
          err,
        );
        for (const unwritten of batch.slice(index))
          mergePending(pendingByCell, unwritten);
        break;
      }
    }
    if (changed.length > 0) {
      roomRegistry.broadcastBattlefieldCells(
        BATTLEFIELD_CONFIG.CELL_SIZE,
        changed,
      );
    }
    return changed;
  }

  private async applyPending(
    pending: PendingCell,
    now: Date,
  ): Promise<BattlefieldCellWire> {
    const [existing] = await this.db
      .select()
      .from(battlefields)
      .where(
        and(
          eq(battlefields.cellX, pending.cellX),
          eq(battlefields.cellY, pending.cellY),
        ),
      )
      .limit(1);

    const mix: Record<string, number> = {};
    let casualties = pending.casualties;
    if (existing) {
      const factor = battlefieldDecayFactor(
        now.getTime() - existing.lastAt.getTime(),
      );
      casualties += existing.casualties * factor;
      for (const [key, count] of Object.entries(existing.mix ?? {})) {
        mix[key] = count * factor;
      }
    }
    for (const [key, count] of pending.mix) {
      mix[key] = (mix[key] ?? 0) + count;
    }

    let written = false;
    if (existing) {
      const updated = await this.db
        .update(battlefields)
        .set({ casualties, mix, lastAt: now })
        .where(eq(battlefields.id, existing.id))
        .returning({ id: battlefields.id });
      written = updated.length > 0;
    }
    if (!written) {
      const inserted = await this.db
        .insert(battlefields)
        .values({
          cellX: pending.cellX,
          cellY: pending.cellY,
          casualties,
          mix,
          firstAt: now,
          lastAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: battlefields.id });
      if (inserted.length === 0) throw new Error("BATTLEFIELD_CELL_CONFLICT");
    }
    return {
      cellX: pending.cellX,
      cellY: pending.cellY,
      casualties,
      mix: toMixWire(mix),
      lastAt: now.toISOString(),
    };
  }

  async getInBounds(
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    now: Date = new Date(),
  ): Promise<BattlefieldCellWire[]> {
    const size = BATTLEFIELD_CONFIG.CELL_SIZE;
    const rows = await this.db
      .select()
      .from(battlefields)
      .where(
        and(
          gte(battlefields.cellX, Math.floor(bounds.minX / size)),
          lte(battlefields.cellX, Math.floor(bounds.maxX / size)),
          gte(battlefields.cellY, Math.floor(bounds.minY / size)),
          lte(battlefields.cellY, Math.floor(bounds.maxY / size)),
        ),
      );
    const cells: BattlefieldCellWire[] = [];
    for (const row of rows) {
      const projected =
        row.casualties *
        battlefieldDecayFactor(now.getTime() - row.lastAt.getTime());
      if (projected < BATTLEFIELD_CONFIG.FLOOR_CASUALTIES) continue;
      cells.push({
        cellX: row.cellX,
        cellY: row.cellY,
        casualties: projected,
        mix: toMixWire(row.mix ?? {}),
        lastAt: row.lastAt.toISOString(),
      });
    }
    return cells;
  }

  decaySweep(now: Date = new Date()): Promise<number> {
    return serialized(() => this.decaySweepNow(now));
  }

  private async decaySweepNow(now: Date): Promise<number> {
    const halfLifeSeconds = BATTLEFIELD_CONFIG.HALF_LIFE_HOURS * 3600;
    const deleted = await this.db
      .delete(battlefields)
      .where(
        sql`${battlefields.casualties} * power(0.5, extract(epoch from (${now.toISOString()}::timestamp - ${battlefields.lastAt})) / ${halfLifeSeconds}) < ${BATTLEFIELD_CONFIG.FLOOR_CASUALTIES}`,
      )
      .returning({ cellX: battlefields.cellX, cellY: battlefields.cellY });
    if (deleted.length > 0) {
      roomRegistry.broadcastBattlefieldCells(
        BATTLEFIELD_CONFIG.CELL_SIZE,
        deleted.map((cell) => ({
          cellX: cell.cellX,
          cellY: cell.cellY,
          casualties: 0,
          mix: [],
          lastAt: now.toISOString(),
        })),
      );
    }
    return deleted.length;
  }
}

function toMixWire(mix: Record<string, number>): BattlefieldMixEntry[] {
  return Object.entries(mix)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => ({ ...parseMixKey(key), count }));
}
