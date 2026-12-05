import { BATTLEFIELD_CONFIG } from "../config/battlefield.config.js";
import type { BattlefieldService } from "../services/battlefield.service.js";

let flushTimer: NodeJS.Timeout | null = null;
let sweepTimer: NodeJS.Timeout | null = null;
let flushing = false;

export function startBattlefieldLoop(service: BattlefieldService) {
  if (flushTimer) return;
  flushTimer = setInterval(() => {
    if (flushing) return;
    flushing = true;
    service
      .flush()
      .catch((err) => console.error("[Battlefield] flush failed", err))
      .finally(() => {
        flushing = false;
      });
  }, BATTLEFIELD_CONFIG.FLUSH_SECONDS * 1000);
  sweepTimer = setInterval(() => {
    service
      .decaySweep()
      .catch((err) => console.error("[Battlefield] decay sweep failed", err));
  }, BATTLEFIELD_CONFIG.DECAY_SWEEP_SECONDS * 1000);
  console.log(
    `[Battlefield] Started (flush every ${BATTLEFIELD_CONFIG.FLUSH_SECONDS}s, sweep every ${BATTLEFIELD_CONFIG.DECAY_SWEEP_SECONDS}s)`,
  );
}

export function stopBattlefieldLoop() {
  if (flushTimer) clearInterval(flushTimer);
  if (sweepTimer) clearInterval(sweepTimer);
  flushTimer = null;
  sweepTimer = null;
}
