import "dotenv/config";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../db/schema.js";
import {
  allianceMembers,
  alliances,
  items,
  kingdoms,
  players,
} from "../db/schema.js";

export function getTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Point it at a throwaway database " +
        "(NOT your dev DB) — the test suite truncates all tables.",
    );
  }
  if (url === process.env.DATABASE_URL) {
    throw new Error(
      "TEST_DATABASE_URL must differ from DATABASE_URL — tests wipe all data.",
    );
  }
  return url;
}

const pool = new Pool({
  connectionString: getTestDatabaseUrl(),
  options: "-c timezone=UTC",
});
export const testDb = drizzle({ client: pool, schema });
export type TestDb = typeof testDb;

export async function closeTestDb() {
  await pool.end();
}

export async function truncateAll() {
  await testDb.execute(
    sql`TRUNCATE players, kingdoms, items, mail, mail_attachments, kingdom_inventory RESTART IDENTITY CASCADE`,
  );
}

let seq = 0;

export async function createPlayer(
  overrides: Partial<typeof players.$inferInsert> = {},
) {
  const n = ++seq;
  const [row] = await testDb
    .insert(players)
    .values({
      username: `tester_${n}`,
      email: `tester_${n}@example.com`,
      passwordHash: "x",
      ...overrides,
    })
    .returning();
  return row!;
}

export async function createKingdom(
  playerId?: string,
  overrides: Partial<typeof kingdoms.$inferInsert> = {},
) {
  const pid = playerId ?? (await createPlayer()).id;
  const n = ++seq;
  const [row] = await testDb
    .insert(kingdoms)
    .values({
      playerId: pid,
      name: `Kingdom_${n}`,
      mapX: n,
      mapY: n,
      ...overrides,
    })
    .returning();
  return row!;
}

export async function createItem(
  overrides: Partial<typeof items.$inferInsert> = {},
) {
  const n = ++seq;
  const [row] = await testDb
    .insert(items)
    .values({
      key: `item_${n}`,
      name: `Item ${n}`,
      iconKey: "icon",
      type: "consumable",
      effect: { kind: "resource_crate", amount: 10 },
      ...overrides,
    })
    .returning();
  return row!;
}

let allianceSeq = 0;

export async function allyKingdoms(
  ...members: Array<{ playerId: string }>
): Promise<string> {
  const n = ++allianceSeq;
  const [alliance] = await testDb
    .insert(alliances)
    .values({
      name: `Alliance ${n}_${Date.now()}`.slice(0, 64),
      tag: `A${n % 10000}`,
      leaderPlayerId: members[0]!.playerId,
    })
    .returning({ id: alliances.id });
  await testDb.insert(allianceMembers).values(
    members.map((member) => ({
      allianceId: alliance!.id,
      playerId: member.playerId,
    })),
  );
  return alliance!.id;
}
