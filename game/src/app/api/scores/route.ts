import { getDb } from "@/db";
import { scores } from "@/db/schema";
import { asc, desc, eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

// lower is better for time-based modes, higher is better for score modes
const MODES: Record<string, "asc" | "desc"> = {
  timetrial: "asc",
  bestlap: "asc",
  traffic: "desc",
  checkpoint: "desc",
  airace: "asc",
};

/** naive in-memory write limiter: 30 submissions per IP per minute */
const hits = new Map<string, { n: number; t: number }>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const cur = hits.get(ip);
  if (!cur || now - cur.t > 60_000) {
    hits.set(ip, { n: 1, t: now });
    return false;
  }
  cur.n++;
  return cur.n > 30;
}

export async function GET(req: Request) {
  const mode = new URL(req.url).searchParams.get("mode") ?? "timetrial";
  if (!MODES[mode]) return Response.json({ error: "bad mode" }, { status: 400 });
  const db = getDb();
  if (!db) return Response.json({ mode, order: MODES[mode], rows: [], offline: true, reason: "no-database" });
  try {
    const rows = await db
      .select({ name: scores.name, value: scores.value, car: scores.car, createdAt: scores.createdAt })
      .from(scores)
      .where(eq(scores.mode, mode))
      .orderBy(MODES[mode] === "asc" ? asc(scores.value) : desc(scores.value))
      .limit(10);
    return Response.json({ mode, order: MODES[mode], rows });
  } catch {
    // database configured but unreachable — still serve the game
    return Response.json({ mode, order: MODES[mode], rows: [], offline: true, reason: "db-unreachable" });
  }
}

export async function POST(req: Request) {
  const db = getDb();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) return Response.json({ ok: false, error: "rate-limited" }, { status: 429 });
  try {
    const body = await req.json();
    const mode = String(body.mode ?? "");
    const value = Math.round(Number(body.value));
    const name = String(body.name ?? "Racer").replace(/[<>&"']/g, "").trim().slice(0, 16) || "Racer";
    const car = String(body.car ?? "vortex").slice(0, 24);
    if (!MODES[mode] || !Number.isFinite(value) || value <= 0 || value > 100_000_000) {
      return Response.json({ error: "invalid" }, { status: 400 });
    }
    if (!db) return Response.json({ ok: false, offline: true, reason: "no-database" }, { status: 503 });
    await db.insert(scores).values({ name, mode, value, car });
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}
