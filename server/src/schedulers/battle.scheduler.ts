import { abortBattle, runBattleTick } from "../services/battle.service.js";

const scheduledTicks = new Map<string, NodeJS.Timeout>();

export function scheduleBattleTick(battleId: string, at: Date) {
  cancelBattleSchedule(battleId);

  const delay = Math.max(at.getTime() - Date.now(), 0);
  const timeout = setTimeout(async () => {
    scheduledTicks.delete(battleId);
    try {
      await runBattleTick(battleId);
    } catch (err) {
      console.error(`[BattleScheduler] tick ${battleId} failed`, err);
      try {
        await abortBattle(battleId);
      } catch (abortErr) {
        console.error(
          `[BattleScheduler] abort ${battleId} also failed`,
          abortErr,
        );
      }
    }
  }, delay);

  scheduledTicks.set(battleId, timeout);
}

export function cancelBattleSchedule(battleId: string) {
  const pendingTick = scheduledTicks.get(battleId);
  if (pendingTick) {
    clearTimeout(pendingTick);
    scheduledTicks.delete(battleId);
  }
}
