import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const cache = globalThis as unknown as {
  gildlinePool?: pg.Pool;
  gildlineLocal?: Promise<PGlite>;
  gildlinePostgresReady?: Promise<void>;
};

function databaseUrl(): string {
  return process.env.DATABASE_URL?.trim() ?? "";
}

function published(): boolean {
  return (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

function building(): boolean {
  return (
    process.env.npm_lifecycle_event === "build" ||
    process.env.NEXT_PHASE === "phase-production-build"
  );
}

function localDataDir(): string | undefined {
  if (process.env.GILDLINE_PGLITE_MEMORY === "1" || building()) {
    return undefined;
  }
  if (process.env.GILDLINE_PGLITE_MEMORY === "0") {
    const custom = process.env.GILDLINE_DATA_DIR?.trim();
    return custom && custom.length > 0 ? custom : ".pglite";
  }
  const custom = process.env.GILDLINE_DATA_DIR?.trim();
  return custom && custom.length > 0 ? custom : ".pglite";
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (databaseUrl() !== "") {
    const pool = await postgresPool();
    return (await pool.query(text, params)).rows as T[];
  }

  if (published() && !building()) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }

  cache.gildlineLocal ??= startLocal().catch((error: unknown) => {
    cache.gildlineLocal = undefined;
    throw error;
  });
  return (await (await cache.gildlineLocal).query<T>(text, params)).rows;
}

export async function execSql(text: string): Promise<void> {
  if (databaseUrl() !== "") {
    const pool = await postgresPool();
    await pool.query(text);
    return;
  }
  if (published() && !building()) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  cache.gildlineLocal ??= startLocal().catch((error: unknown) => {
    cache.gildlineLocal = undefined;
    throw error;
  });
  await (await cache.gildlineLocal).exec(text);
}

async function postgresPool(): Promise<pg.Pool> {
  cache.gildlinePool ??= new pg.Pool({ connectionString: databaseUrl(), max: 5 });
  cache.gildlinePostgresReady ??= migratePostgres(cache.gildlinePool).catch((error: unknown) => {
    cache.gildlinePostgresReady = undefined;
    throw error;
  });
  await cache.gildlinePostgresReady;
  return cache.gildlinePool;
}

async function migratePostgres(pool: pg.Pool): Promise<void> {
  const files = (await readdir("migrations").catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
  if (files.length === 0) return;
  const client = await pool.connect();
  let locked = false;
  try {
    if ((await pendingMigrations(client, files)).length === 0) return;
    await client.query("set lock_timeout = '15s'");
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      try {
        await client.query("select pg_advisory_lock(7272741)");
        locked = true;
        break;
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
        if (code !== "55P03" || attempt === 8) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
    }
    await client.query(
      "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    for (const file of await pendingMigrations(client, files)) {
      await client.query("begin");
      try {
        await client.query(await readFile(`migrations/${file}`, "utf8"));
        await client.query("insert into schema_migrations (name) values ($1)", [file]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    }
  } finally {
    if (locked) await client.query("select pg_advisory_unlock(7272741)").catch(() => undefined);
    client.release();
  }
}

async function pendingMigrations(client: pg.PoolClient, files: string[]): Promise<string[]> {
  const exists = await client.query<{ name: string | null }>("select to_regclass('public.schema_migrations') as name");
  if (!exists.rows[0]?.name) return files;
  const done = new Set((await client.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name));
  return files.filter((name) => !done.has(name));
}

async function startLocal(): Promise<PGlite> {
  const dir = localDataDir();
  const db = dir ? new PGlite(dir) : new PGlite();
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name),
    );
    const files = (await readdir("migrations").catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files.filter((name) => !done.has(name))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}

export async function closeDb(): Promise<void> {
  if (cache.gildlinePool) {
    await cache.gildlinePool.end();
    cache.gildlinePool = undefined;
    cache.gildlinePostgresReady = undefined;
  }
  if (cache.gildlineLocal) {
    const db = await cache.gildlineLocal.catch(() => undefined);
    cache.gildlineLocal = undefined;
    await db?.close().catch(() => undefined);
  }
}

export function newId(): string {
  return crypto.randomUUID();
}

export function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return new Date(String(value)).toISOString();
}

export function num(value: unknown): number {
  return typeof value === "number" ? value : Number(value);
}

export function bool(value: unknown): boolean {
  return value === true || value === "t" || value === "true" || value === 1;
}
