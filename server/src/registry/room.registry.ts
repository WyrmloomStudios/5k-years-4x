import type { FastifyInstance } from "fastify";
import { WorldRoom } from "../rooms/world.room.js";

class RoomRegistry {
  private _worldRoom: WorldRoom | null = null;
  private _worldRoomGeneration = 0;
  private _app: FastifyInstance | null = null;

  setWorldRoom(room: WorldRoom) {
    this._worldRoom = room;
    this._worldRoomGeneration += 1;
    console.log("[RoomRegistry] WorldRoom registered");
  }

  setApp(app: FastifyInstance) {
    this._app = app;
  }

  get app(): FastifyInstance | null {
    return this._app;
  }

  get worldRoom(): WorldRoom | null {
    return this._worldRoom;
  }

  get worldRoomGeneration(): number {
    return this._worldRoomGeneration;
  }

  getOnlineKingdomIds(): string[] {
    return this._worldRoom?.getOnlineKingdomIds() ?? [];
  }

  broadcastMarchStarted(
    data: Parameters<WorldRoom["broadcastMarchStarted"]>[0],
  ) {
    this._worldRoom?.broadcastMarchStarted(data);
  }

  broadcastMarchUpdated(marchId: string, status: string, returnsAt?: Date) {
    this._worldRoom?.broadcastMarchUpdated(marchId, status, returnsAt);
  }

  broadcastMarchMoved(data: Parameters<WorldRoom["broadcastMarchMoved"]>[0]) {
    this._worldRoom?.broadcastMarchMoved(data);
  }

  broadcastMarchReaimed(
    data: Parameters<WorldRoom["broadcastMarchReaimed"]>[0],
  ) {
    this._worldRoom?.broadcastMarchReaimed(data);
  }

  broadcastMarchRetimed(
    data: Parameters<WorldRoom["broadcastMarchRetimed"]>[0],
  ) {
    this._worldRoom?.broadcastMarchRetimed(data);
  }

  broadcastMarchRemoved(marchId: string) {
    this._worldRoom?.broadcastMarchRemoved(marchId);
  }

  broadcastMarchFormationChanged(
    marchId: string,
    state: Parameters<WorldRoom["broadcastMarchFormationChanged"]>[1],
  ) {
    this._worldRoom?.broadcastMarchFormationChanged(marchId, state);
  }

  broadcastMarchEmote(marchId: string, emote: string) {
    this._worldRoom?.broadcastMarchEmote(marchId, emote);
  }

  broadcastMarchTroopsChanged(
    marchId: string,
    troops: Parameters<WorldRoom["broadcastMarchTroopsChanged"]>[1],
  ) {
    this._worldRoom?.broadcastMarchTroopsChanged(marchId, troops);
  }

  sendSiegeAlert(
    defenderPlayerId: string,
    data: Parameters<WorldRoom["sendSiegeAlert"]>[1],
  ) {
    this._worldRoom?.sendSiegeAlert(defenderPlayerId, data);
  }

  broadcastBattleEnded(
    event: Parameters<WorldRoom["broadcastBattleEnded"]>[0],
  ) {
    this._worldRoom?.broadcastBattleEnded(event);
  }

  sendBattleResult(
    playerIds: string[],
    report: Parameters<WorldRoom["sendBattleResult"]>[1],
  ) {
    this._worldRoom?.sendBattleResult(playerIds, report);
  }

  broadcastBattleArmiesHealed(
    battleId: string,
    entries: Parameters<WorldRoom["broadcastBattleArmiesHealed"]>[1],
    battleMarchIds: string[],
    turnMs: number,
  ) {
    this._worldRoom?.broadcastBattleArmiesHealed(
      battleId,
      entries,
      battleMarchIds,
      turnMs,
    );
  }

  broadcastBattleArmiesDamaged(
    battleId: string,
    entries: Parameters<WorldRoom["broadcastBattleArmiesDamaged"]>[1],
    battleMarchIds: string[],
    turnMs: number,
  ) {
    this._worldRoom?.broadcastBattleArmiesDamaged(
      battleId,
      entries,
      battleMarchIds,
      turnMs,
    );
  }

  broadcastBattleRageChanged(
    battleId: string,
    maxRage: number,
    entries: Parameters<WorldRoom["broadcastBattleRageChanged"]>[2],
    battleMarchIds: string[],
  ) {
    this._worldRoom?.broadcastBattleRageChanged(
      battleId,
      maxRage,
      entries,
      battleMarchIds,
    );
  }

  broadcastBattleDebuffsApplied(
    battleId: string,
    entries: Parameters<WorldRoom["broadcastBattleDebuffsApplied"]>[1],
    battleMarchIds: string[],
  ) {
    this._worldRoom?.broadcastBattleDebuffsApplied(
      battleId,
      entries,
      battleMarchIds,
    );
  }

  broadcastCombatantEffects(
    entries: Parameters<WorldRoom["broadcastCombatantEffects"]>[0],
    marchIds: string[],
  ) {
    this._worldRoom?.broadcastCombatantEffects(entries, marchIds);
  }

  broadcastBattleSkillsTriggered(
    battleId: string,
    entries: Parameters<WorldRoom["broadcastBattleSkillsTriggered"]>[1],
    battleMarchIds: string[],
  ) {
    this._worldRoom?.broadcastBattleSkillsTriggered(
      battleId,
      entries,
      battleMarchIds,
    );
  }

  broadcastBattleSkillsCast(
    battleId: string,
    entries: Parameters<WorldRoom["broadcastBattleSkillsCast"]>[1],
    battleMarchIds: string[],
  ) {
    this._worldRoom?.broadcastBattleSkillsCast(
      battleId,
      entries,
      battleMarchIds,
    );
  }

  sendPlayerNotification(playerId: string, type: string, data: any) {
    this._worldRoom?.sendPlayerNotification(playerId, type, data);
  }

  setSessionAlliance(playerId: string, allianceId: string | null) {
    this._worldRoom
      ?.setSessionAlliance(playerId, allianceId)
      .catch((err) => console.warn("[RoomRegistry] session alliance:", err));
  }

  clearAllianceSessions(allianceId: string) {
    this._worldRoom
      ?.clearAllianceSessions(allianceId)
      .catch((err) => console.warn("[RoomRegistry] alliance sessions:", err));
  }

  sendAllianceMemberJoined(
    allianceId: string,
    member: Parameters<WorldRoom["sendAllianceMemberJoined"]>[1],
  ) {
    this._worldRoom?.sendAllianceMemberJoined(allianceId, member);
  }

  sendAllianceMemberRankChanged(
    allianceId: string,
    member: Parameters<WorldRoom["sendAllianceMemberRankChanged"]>[1],
  ) {
    this._worldRoom?.sendAllianceMemberRankChanged(allianceId, member);
  }

  sendAllianceMemberRemoved(
    allianceId: string,
    playerId: string,
    reason: string,
  ) {
    this._worldRoom?.sendAllianceMemberRemoved(allianceId, playerId, reason);
  }

  sendKingdomTroopsChanged(
    playerId: string,
    kingdomId: string,
    troops: unknown[],
  ) {
    this._worldRoom?.sendKingdomTroopsChanged(playerId, kingdomId, troops);
  }

  sendKingdomResources(
    playerId: string,
    snapshot: Parameters<WorldRoom["sendKingdomResources"]>[1],
  ) {
    this._worldRoom?.sendKingdomResources(playerId, snapshot);
  }

  sendCommanderUnlocked(
    playerId: string,
    commander: Parameters<WorldRoom["sendCommanderUnlocked"]>[1],
  ) {
    this._worldRoom?.sendCommanderUnlocked(playerId, commander);
  }

  sendInventoryChanged(playerId: string) {
    this._worldRoom?.sendInventoryChanged(playerId);
  }

  sendWildGathered(playerId: string, gathered: unknown) {
    this._worldRoom?.sendWildGathered(playerId, gathered);
  }

  sendCraftingCompleted(playerId: string, completed: unknown) {
    this._worldRoom?.sendCraftingCompleted(playerId, completed);
  }

  sendCommanderProgress(
    playerId: string,
    progress: Parameters<WorldRoom["sendCommanderProgress"]>[1],
  ) {
    this._worldRoom?.sendCommanderProgress(playerId, progress);
  }

  broadcastChatMessage(
    message: Parameters<WorldRoom["broadcastChatMessage"]>[0],
  ) {
    this._worldRoom
      ?.broadcastChatMessage(message)
      .catch((err) => console.warn("[RoomRegistry] chat broadcast:", err));
  }

  sendNewMail(
    kingdomId: string,
    mail: Parameters<WorldRoom["sendNewMail"]>[1],
  ) {
    this._worldRoom?.sendNewMail(kingdomId, mail);
  }

  broadcastNpcSpawned(npc: Parameters<WorldRoom["broadcastNpcSpawned"]>[0]) {
    this._worldRoom?.broadcastNpcSpawned(npc);
  }

  broadcastNpcStatusChanged(
    npcId: string,
    status: string,
    engagedKingdomIds: string[] = [],
  ) {
    this._worldRoom?.broadcastNpcStatusChanged(
      npcId,
      status,
      engagedKingdomIds,
    );
  }

  broadcastNpcRemoved(npcId: string) {
    this._worldRoom?.broadcastNpcRemoved(npcId);
  }

  broadcastNpcMoved(
    npcId: string,
    mapX: number,
    mapY: number,
    durationMs: number,
  ) {
    this._worldRoom?.broadcastNpcMoved(npcId, mapX, mapY, durationMs);
  }

  broadcastNpcTroopsChanged(
    npcId: string,
    troops: Parameters<WorldRoom["broadcastNpcTroopsChanged"]>[1],
  ) {
    this._worldRoom?.broadcastNpcTroopsChanged(npcId, troops);
  }

  broadcastBattlefieldCells(
    cellSize: number,
    cells: Parameters<WorldRoom["broadcastBattlefieldCells"]>[1],
  ) {
    this._worldRoom?.broadcastBattlefieldCells(cellSize, cells);
  }

  broadcastNodesSpawned(
    spawned: Parameters<WorldRoom["broadcastNodesSpawned"]>[0],
  ) {
    this._worldRoom?.broadcastNodesSpawned(spawned);
  }

  broadcastNodeDataChanged(
    nodeId: string,
    data: Record<string, unknown>,
    mapX: number,
    mapY: number,
  ) {
    this._worldRoom?.broadcastNodeDataChanged(nodeId, data, mapX, mapY);
  }

  broadcastNodesRemoved(
    removed: Parameters<WorldRoom["broadcastNodesRemoved"]>[0],
  ) {
    this._worldRoom?.broadcastNodesRemoved(removed);
  }

  broadcastNodeOccupancyChanged(
    change: Parameters<WorldRoom["broadcastNodeOccupancyChanged"]>[0],
  ) {
    this._worldRoom?.broadcastNodeOccupancyChanged(change);
  }

  sendKingdomPower(playerId: string, kingdomId: string, totalPower: number) {
    this._worldRoom?.sendKingdomPower(playerId, kingdomId, totalPower);
  }

  broadcastAllianceBuildingPlaced(
    building: Parameters<WorldRoom["broadcastAllianceBuildingPlaced"]>[0],
  ) {
    this._worldRoom?.broadcastAllianceBuildingPlaced(building);
  }

  broadcastAllianceBuildingChanged(
    building: Parameters<WorldRoom["broadcastAllianceBuildingChanged"]>[0],
  ) {
    this._worldRoom?.broadcastAllianceBuildingChanged(building);
  }

  broadcastAllianceBuildingRemoved(buildingId: string) {
    this._worldRoom?.broadcastAllianceBuildingRemoved(buildingId);
  }
}

export const roomRegistry = new RoomRegistry();
