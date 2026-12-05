import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import pg from "pg";

export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
let pool: pg.Pool | undefined;
let local: Promise<PGlite> | undefined;

// int8 (count(*), bigint columns) arrives as string by default; all our values fit in a JS number.
pg.types.setTypeParser(20, (v) => Number(v));

function getPool(): pg.Pool {
  pool ??= new pg.Pool({ connectionString: databaseUrl, max: 5, idleTimeoutMillis: 10_000 });
  return pool;
}

function getLocal(): Promise<PGlite> {
  local ??= startLocal().catch((error: unknown) => {
    local = undefined;
    throw error;
  });
  return local;
}

async function startLocal(): Promise<PGlite> {
  const { PGlite } = await import("@electric-sql/pglite");
  // PGLITE_DIR (local testing only) keeps the fallback database on disk across restarts.
  const db = new PGlite(process.env.PGLITE_DIR?.trim() || undefined);
  const dir = path.join(process.cwd(), "migrations");
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    await db.exec(await readFile(path.join(dir, file), "utf8"));
  }
  return db;
}

function normalize<T>(rows: unknown[]): T[] {
  // PGlite returns int8 as bigint; make both backends agree on plain numbers.
  for (const row of rows as Record<string, unknown>[]) {
    for (const key in row) {
      if (typeof row[key] === "bigint") row[key] = Number(row[key]);
    }
  }
  return rows as T[];
}

export const sql: Query = async <T,>(text: string, params: unknown[] = []) => {
  if (databaseUrl !== "") {
    return (await getPool().query(text, params)).rows as T[];
  }
  return normalize<T>((await (await getLocal()).query(text, params)).rows);
};

export async function tx<R>(fn: (q: Query) => Promise<R>): Promise<R> {
  if (databaseUrl !== "") {
    const client = await getPool().connect();
    try {
      await client.query("begin");
      const q: Query = async <T,>(text: string, params: unknown[] = []) =>
        (await client.query(text, params)).rows as T[];
      const result = await fn(q);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  const db = await getLocal();
  return db.transaction(async (t) => {
    const q: Query = async <T,>(text: string, params: unknown[] = []) =>
      normalize<T>((await t.query(text, params)).rows);
    return fn(q);
  });
}
