import { Pool } from "pg";

export async function wipeSchema(connectionString: string) {
  const pool = new Pool({ connectionString });
  await pool.query(
    "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;",
  );
  await pool.query("DROP SCHEMA IF EXISTS drizzle CASCADE;");
  await pool.query(
    "GRANT ALL ON SCHEMA public TO postgres; GRANT ALL ON SCHEMA public TO public;",
  );
  await pool.end();
}
