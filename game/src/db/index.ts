import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/**
 * Lazy Postgres access.
 *
 * The database only backs the optional LAN leaderboard, so a missing
 * DATABASE_URL must never take the API down: callers ask for a client and get
 * `null` when the feature is not configured.
 */
const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
  __apexDb?: NodePgDatabase<Record<string, unknown>>;
};

export function hasDatabase(): boolean {
  return !!process.env.DATABASE_URL?.trim();
}

export function getDb(): NodePgDatabase<Record<string, unknown>> | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!globalForDb.__apexDb) {
    const pool =
      globalForDb.__arenaNextJsPostgresqlPool ??
      new Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 4000 });
    if (process.env.NODE_ENV !== "production") globalForDb.__arenaNextJsPostgresqlPool = pool;
    globalForDb.__apexDb = drizzle(pool);
  }
  return globalForDb.__apexDb;
}

export function resetDb(): void {
  globalForDb.__apexDb = undefined;
}
