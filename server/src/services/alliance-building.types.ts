export interface AllianceBuildingWire {
  id: string;
  allianceId: string;
  allianceTag: string;
  allianceName: string;
  type: string;
  status: string;
  mapX: number;
  mapY: number;
  radius: number;
  territoryRadius: number;
  workRequired: number;
  workDone: number;
  workAccruedAt: string;
  ratePerSecond: number;
  garrisonTroops: number;
  garrisonMarches: number;
  completesAt: string | null;
  startedAt: string;
  completedAt: string | null;
  version: number;
}

export interface AllianceBuildingGarrisonEntry {
  marchId: string;
  kingdomId: string;
  kingdomName: string;
  playerName: string;
  troops: number;
}
