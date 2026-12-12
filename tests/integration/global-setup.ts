import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

/** Resets the TEST database and applies every migration.sql in order. */
export default async function setup(): Promise<void> {
  const url =
    process.env.TEST_DATABASE_URL ??
    "postgresql://postgres:postgres@localhost:5432/mailbox_orders_test?schema=public";

  const dbName = new URL(url).pathname.replace("/", "");
  if (!dbName.includes("test") || url === process.env.DATABASE_URL) {
    throw new Error(`Refusing to reset "${dbName}": integration tests need a dedicated *test* database`);
  }

  const client = new Client({ connectionString: url.split("?")[0] });
  await client.connect();
  try {
    await client.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
    const dir = path.resolve(__dirname, "../../prisma/migrations");
    const migrations = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const m of migrations) {
      await client.query(fs.readFileSync(path.join(dir, m, "migration.sql"), "utf8"));
    }
  } finally {
    await client.end();
  }
}
