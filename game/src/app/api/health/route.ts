import { getDb, hasDatabase } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  const base = { ok: true, game: "apex-rush", database: hasDatabase() ? "configured" : "not-configured" };
  const db = getDb();
  if (!db) return Response.json(base, { status: 200 });
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ...base, database: "up" });
  } catch {
    return Response.json({ ...base, ok: false, database: "down" }, { status: 503 });
  }
}
