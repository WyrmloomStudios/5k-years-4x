import { eq } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { players, kingdoms } from "../db/index.js";

const SELF_COLUMNS = {
  id: true,
  username: true,
  email: true,
  preferredLanguage: true,
  role: true,
  createdAt: true,
} as const;

const PUBLIC_COLUMNS = {
  id: true,
  username: true,
  createdAt: true,
} as const;

const PUBLIC_KINGDOM_COLUMNS = {
  id: true,
  name: true,
  faction: true,
  mapX: true,
  mapY: true,
  totalPower: true,
} as const;

export class PlayerService {
  constructor(private readonly db: DB) {}

  async findById(id: string) {
    return this.db.query.players.findFirst({
      where: eq(players.id, id),
      columns: SELF_COLUMNS,
      with: { kingdom: true },
    });
  }

  async findPublicById(id: string) {
    return this.db.query.players.findFirst({
      where: eq(players.id, id),
      columns: PUBLIC_COLUMNS,
      with: { kingdom: { columns: PUBLIC_KINGDOM_COLUMNS } },
    });
  }

  async getKingdom(playerId: string) {
    return this.db.query.kingdoms.findFirst({
      where: eq(kingdoms.playerId, playerId),
    });
  }
}
