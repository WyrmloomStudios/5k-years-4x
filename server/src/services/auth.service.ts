import { randomBytes } from "node:crypto";
import { and, eq, inArray, ne, or } from "drizzle-orm";
import bcrypt from "bcryptjs";
import type { DB } from "../db/index.js";
import {
  players,
  kingdoms,
  buildings,
  kingdomTroops,
  troops,
  kingdomStats,
  marches,
} from "../db/index.js";
import { factionEnum } from "../db/schema.js";
import { accrueKingdomResources } from "./resource-accrual.js";
import { topUpKingdomTroops } from "./troop-topup.js";
import { topUpKingdomResources } from "./resource-topup.js";
import {
  DEV_ACCOUNT_EMAIL_DOMAIN,
  isDevAccountEmail,
} from "../config/dev.config.js";
import {
  findKingdomSpotNear,
  findRandomKingdomSpot,
  isKingdomSpotClear,
  withMapPlacementLock,
} from "./kingdom-placement.js";
import {
  DEV_KINGDOM_CLUSTER,
  KINGDOM_PLACEMENT_RETRIES,
} from "../config/kingdom.config.js";

function devClusterAnchor(slot: number): { x: number; y: number } {
  const index = slot - 1;
  return {
    x:
      DEV_KINGDOM_CLUSTER.originX +
      (index % DEV_KINGDOM_CLUSTER.columns) * DEV_KINGDOM_CLUSTER.spacing,
    y:
      DEV_KINGDOM_CLUSTER.originY +
      Math.floor(index / DEV_KINGDOM_CLUSTER.columns) *
        DEV_KINGDOM_CLUSTER.spacing,
  };
}

const SALT_ROUNDS = 10;
function unguessablePassword(): string {
  return randomBytes(32).toString("base64url");
}

export type Faction = (typeof factionEnum.enumValues)[number];

export interface RegisterInput {
  username: string;
  email: string;
  password: string;
  kingdomName: string;
  faction: Faction;
}

export interface LoginInput {
  email: string;
  password: string;
}

export class AuthService {
  constructor(private readonly db: DB) {}

  async register(input: RegisterInput) {
    const { username, email, password, kingdomName, faction } = input;

    const existingEmail = await this.db.query.players.findFirst({
      where: eq(players.email, email),
    });
    if (existingEmail) throw new Error("EMAIL_TAKEN");

    const existingUsername = await this.db.query.players.findFirst({
      where: eq(players.username, username),
    });
    if (existingUsername) throw new Error("USERNAME_TAKEN");

    const existingKingdomName = await this.db.query.kingdoms.findFirst({
      where: eq(kingdoms.name, kingdomName),
    });
    if (existingKingdomName) throw new Error("KINGDOM_NAME_TAKEN");

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    for (let attempt = 0; attempt < KINGDOM_PLACEMENT_RETRIES; attempt++) {
      const spot = await findRandomKingdomSpot(this.db);
      if (!spot) throw new Error("NO_KINGDOM_SPOT");
      const registered = await this.registerAt(
        { username, email, kingdomName, faction },
        passwordHash,
        spot,
      );
      if (registered) return registered;
    }
    throw new Error("NO_KINGDOM_SPOT");
  }

  private async registerAt(
    input: Omit<RegisterInput, "password">,
    passwordHash: string,
    spot: { x: number; y: number },
  ) {
    const { username, email, kingdomName, faction } = input;
    return withMapPlacementLock(this.db, async (tx) => {
      if (!(await isKingdomSpotClear(tx, spot))) return null;

      const [player] = await tx
        .insert(players)
        .values({ username, email, passwordHash })
        .returning();

      if (!player) throw new Error("PLAYER_INSERT_FAILED");

      const [kingdom] = await tx
        .insert(kingdoms)
        .values({
          playerId: player.id,
          name: kingdomName,
          faction,
          mapX: spot.x,
          mapY: spot.y,
        })
        .returning();

      await tx.insert(kingdomStats).values({
        kingdomId: kingdom!.id,
        kills: 0,
        deaths: 0,
      });

      if (!kingdom) throw new Error("KINGDOM_INSERT_FAILED");

      await tx.insert(buildings).values({
        kingdomId: kingdom.id,
        type: "castle",
        level: 1,
        x: 0,
        z: 0,
        rotation: 0,
      });

      const catalog = await tx
        .select({ id: troops.id })
        .from(troops)
        .where(eq(troops.faction, faction));
      if (catalog.length > 0)
        await tx
          .insert(kingdomTroops)
          .values(
            catalog.map(({ id: troopId }) => ({
              kingdomId: kingdom.id,
              troopId,
              count: 0,
              woundedCount: 0,
            })),
          )
          .onConflictDoNothing({
            target: [kingdomTroops.kingdomId, kingdomTroops.troopId],
          });

      return { player, kingdom };
    });
  }

  async login(input: LoginInput) {
    const { email, password } = input;
    if (isDevAccountEmail(email)) throw new Error("INVALID_CREDENTIALS");

    const player = await this.db.query.players.findFirst({
      where: eq(players.email, email),
      with: { kingdom: true },
    });
    if (!player) throw new Error("INVALID_CREDENTIALS");

    const passwordMatch = await bcrypt.compare(password, player.passwordHash);
    if (!passwordMatch) throw new Error("INVALID_CREDENTIALS");

    if (player.kingdom) {
      const accrued = await accrueKingdomResources(this.db, player.kingdom.id);
      if (accrued) player.kingdom = accrued;
    }

    return player;
  }

  async devSession(slot: number, faction: Faction) {
    const username = `devplayer${slot}`;
    let created = false;
    const existing = await this.db.query.players.findFirst({
      where: eq(players.username, username),
    });
    if (!existing) {
      try {
        await this.register({
          username,
          email: `${username}${DEV_ACCOUNT_EMAIL_DOMAIN}`,
          password: unguessablePassword(),
          kingdomName: `Dev Kingdom ${slot}`,
          faction,
        });
        created = true;
      } catch (error) {
        const raced = await this.db.query.players.findFirst({
          where: eq(players.username, username),
        });
        if (!raced) throw error;
      }
    }

    await this.db
      .update(players)
      .set({
        role: "admin",
        ...(created
          ? {}
          : {
              passwordHash: await bcrypt.hash(
                unguessablePassword(),
                SALT_ROUNDS,
              ),
            }),
        updatedAt: new Date(),
      })
      .where(eq(players.username, username));

    const player = await this.db.query.players.findFirst({
      where: eq(players.username, username),
      with: { kingdom: true },
    });
    if (!player?.kingdom) throw new Error("DEV_KINGDOM_MISSING");
    if (player.kingdom.faction !== faction) {
      await this.switchKingdomFaction(player.kingdom.id, faction);
      player.kingdom.faction = faction;
    }
    await topUpKingdomTroops(this.db, player.kingdom.id);
    const funded = await topUpKingdomResources(this.db, player.kingdom.id);
    if (funded) player.kingdom = funded;
    const kingdom = await this.placeInDevCluster(player.kingdom, slot);
    return { player, kingdom, created };
  }

  private async switchKingdomFaction(
    kingdomId: string,
    faction: Faction,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(kingdoms)
        .set({ faction, updatedAt: new Date() })
        .where(eq(kingdoms.id, kingdomId));
      const otherFactionTroops = tx
        .select({ id: troops.id })
        .from(troops)
        .where(ne(troops.faction, faction));
      await tx
        .delete(kingdomTroops)
        .where(
          and(
            eq(kingdomTroops.kingdomId, kingdomId),
            inArray(kingdomTroops.troopId, otherFactionTroops),
          ),
        );
    });
  }

  private async placeInDevCluster<
    T extends { id: string; mapX: number; mapY: number },
  >(kingdom: T, slot: number): Promise<T> {
    const anchor = devClusterAnchor(slot);
    const offset = Math.hypot(kingdom.mapX - anchor.x, kingdom.mapY - anchor.y);
    if (offset <= DEV_KINGDOM_CLUSTER.tolerance) return kingdom;

    const [activeMarch] = await this.db
      .select({ id: marches.id })
      .from(marches)
      .where(
        and(
          ne(marches.status, "arrived"),
          or(
            eq(marches.attackerKingdomId, kingdom.id),
            eq(marches.targetKingdomId, kingdom.id),
          ),
        ),
      )
      .limit(1);
    if (activeMarch) return kingdom;

    let spot: { x: number; y: number } | null;
    try {
      spot = await withMapPlacementLock(this.db, async (tx) => {
        const found = await findKingdomSpotNear(
          tx,
          anchor,
          DEV_KINGDOM_CLUSTER.searchRadius,
          kingdom.id,
        );
        if (!found) return null;
        await tx
          .update(kingdoms)
          .set({ mapX: found.x, mapY: found.y, updatedAt: new Date() })
          .where(eq(kingdoms.id, kingdom.id));
        return found;
      });
    } catch (error) {
      if (error instanceof Error && error.message === "MAP_BUSY")
        return kingdom;
      throw error;
    }
    if (!spot) return kingdom;
    return { ...kingdom, mapX: spot.x, mapY: spot.y };
  }
}
