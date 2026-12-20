import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const url = process.env.DATABASE_URL?.trim() ?? "";
const files = (await readdir("migrations").catch(() => []))
  .filter((file) => file.endsWith(".sql"))
  .sort();

if (url === "" || files.length === 0) {
  console.log("migrate: nothing to do");
  process.exit(0);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL_UNPOOLED?.trim() || url,
});
await client.connect();

async function pendingFiles() {
  const exists = await client.query("select to_regclass('public.schema_migrations') as name");
  if (!exists.rows[0]?.name) return files;
  const done = new Set((await client.query("select name from schema_migrations")).rows.map((row) => row.name));
  return files.filter((name) => !done.has(name));
}

async function lockForMigration() {
  await client.query("set lock_timeout = '15s'");
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    try {
      await client.query("select pg_advisory_lock(7272741)");
      return;
    } catch (error) {
      if (error?.code !== "55P03" || attempt === 8) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
}

try {
  if ((await pendingFiles()).length === 0) {
    console.log("migrate: nothing to do");
  } else {
    await lockForMigration();
    await client.query(
      "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const pending = await pendingFiles();
    for (const file of pending) {
      await client.query("begin");
      try {
        await client.query(await readFile(`migrations/${file}`, "utf8"));
        await client.query("insert into schema_migrations (name) values ($1)", [file]);
        await client.query("commit");
        console.log(`migrate: applied ${file}`);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    }
    await client.query("select pg_advisory_unlock(7272741)");
  }
} finally {
  await client.end();
}
