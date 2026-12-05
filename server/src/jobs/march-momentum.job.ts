import { and, inArray, ne, or } from "drizzle-orm";
import {
  MOMENTUM_PRUNE_EVERY_TICKS,
  MOMENTUM_TICK_INTERVAL_MS,
} from "../config/march.config.js";
import { NO_FORMATION } from "../config/formation.config.js";
import { db } from "../db/index.js";
import { marches } from "../db/schema.js";
import { findBattleIdByParticipant } from "../services/battle.service.js";
import {
  clearTimedSpeed,
  combatSpeedMultiplier,
  forgetMomentum,
  momentumArmyIds,
  momentumOf,
  pacedArmyIds,
  samePace,
  steerMomentum,
} from "../services/combat-speed.js";
import {
  forgetEffects,
  publishEffects,
  worldEffects,
} from "../services/march-effects.js";
import { MarchService, PACED_LEG_COLUMNS } from "../services/march.service.js";

const appliedPaceByMarchId = new Map<string, number>();
let worldEffectIds = new Set<string>();
let timer: NodeJS.Timeout | null = null;
let running = false;
let ticks = 0;

export function startMomentumTickLoop() {
  if (timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    runMomentumTick()
      .catch((err) => console.error("[MomentumTick] iteration failed", err))
      .finally(() => {
        running = false;
      });
  }, MOMENTUM_TICK_INTERVAL_MS);
  console.log(`[MomentumTick] Started (every ${MOMENTUM_TICK_INTERVAL_MS}ms)`);
}

export function stopMomentumTickLoop() {
  if (timer) clearInterval(timer);
  timer = null;
}

export async function runMomentumTick(nowMs: number = Date.now()) {
  ticks += 1;
  if (ticks % MOMENTUM_PRUNE_EVERY_TICKS === 0)
    await pruneFinishedMarches(pacedArmyIds());

  const marchService = new MarchService(db);
  const tracked = await loadTrackedMarches();
  const observedAt = Math.max(nowMs, Date.now());
  await steerAll(marchService, tracked, observedAt);
  publishWorldEffects(tracked, observedAt);
  for (const marchId of pacedArmyIds()) {
    if (findBattleIdByParticipant(marchId)) {
      appliedPaceByMarchId.delete(marchId);
      continue;
    }
    const wanted = combatSpeedMultiplier(marchId, nowMs);
    const applied = appliedPaceByMarchId.get(marchId);
    if (applied !== undefined && samePace(applied, wanted)) continue;
    if (await marchService.ensurePace(marchId))
      appliedPaceByMarchId.set(marchId, wanted);
  }
}

type TrackedMarch = Awaited<ReturnType<typeof loadTrackedMarches>>[number];

async function loadTrackedMarches() {
  const carrying = momentumArmyIds();
  const formed = and(
    ne(marches.formation, NO_FORMATION),
    ne(marches.status, "arrived"),
  );
  return db
    .select(PACED_LEG_COLUMNS)
    .from(marches)
    .where(
      carrying.length > 0 ? or(inArray(marches.id, carrying), formed) : formed,
    );
}

function publishWorldEffects(tracked: TrackedMarch[], nowMs: number) {
  const rowById = new Map(tracked.map((row) => [row.id, row]));
  const candidates = new Set([...rowById.keys(), ...worldEffectIds]);
  const entries = [];
  const published = new Set<string>();
  for (const marchId of candidates) {
    if (findBattleIdByParticipant(marchId)) continue;
    const effects = worldEffects(marchId, rowById.get(marchId) ?? null, nowMs);
    entries.push({ combatantId: marchId, effects });
    if (effects.length > 0) published.add(marchId);
  }
  worldEffectIds = published;
  if (entries.length > 0)
    publishEffects(
      entries,
      entries.map((entry) => entry.combatantId),
    );
}

async function steerAll(
  marchService: MarchService,
  tracked: TrackedMarch[],
  observedAt: number,
) {
  for (const row of tracked) {
    if (!momentumOf(row.id)) continue;
    const steered = steerMomentum(
      row.id,
      MarchService.movingHeading(row, observedAt),
      observedAt,
    );
    if (steered) await marchService.saveMomentum(row.id, steered);
  }
}

async function pruneFinishedMarches(marchIds: string[]) {
  if (marchIds.length === 0) return;
  const live = await db
    .select({ id: marches.id })
    .from(marches)
    .where(and(inArray(marches.id, marchIds), ne(marches.status, "arrived")));
  const liveIds = new Set(live.map((row) => row.id));
  for (const marchId of marchIds) {
    if (liveIds.has(marchId)) continue;
    forgetMomentum(marchId);
    forgetEffects(marchId);
    clearTimedSpeed(marchId);
    appliedPaceByMarchId.delete(marchId);
  }
}
