import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { wipeSchema } from "../db/wipe-schema.js";
import { getTestDatabaseUrl } from "./db.js";

export default async function setup() {
  const url = getTestDatabaseUrl();

  await wipeSchema(url);

  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder: "./src/db/migrations" });
  await pool.end();
}
