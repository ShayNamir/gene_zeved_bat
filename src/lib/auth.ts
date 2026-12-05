import { timingSafeEqual } from "node:crypto";
import { sql, tx } from "./db";
import { ensureInit } from "./game";

// Counted across all callers: client IP headers can be forged, so a per-IP lockout is bypassable.
const MAX_FAILS = 20;
const LOCK_MS = 2 * 60_000;
const GLOBAL_KEY = "*";

function hostPin() {
  return process.env.HOST_PIN?.trim() ?? "";
}

function safeEq(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** The PIN only comes from the HOST_PIN environment variable; there is no first-visit setup. */
export async function pinStatus() {
  return { pinSet: true };
}

export type AuthResult = { ok: true } | { ok: false; status: number; error: string };

export async function verifyHost(req: Request, explicitPin?: string): Promise<AuthResult> {
  await ensureInit();
  const envPin = hostPin();
  if (!envPin) return { ok: false, status: 503, error: "קוד המנחה עוד לא הוגדר (HOST_PIN)" };
  const pin = (explicitPin ?? req.headers.get("x-host-pin") ?? "").trim();
  const now = Date.now();
  // Every attempt reserves a failure atomically; a correct PIN gives its reservation back.
  const locked = await tx(async (q) => {
    await q(`insert into auth_fails (ip, fails, lock_until) values ($1, 0, 0) on conflict (ip) do nothing`, [
      GLOBAL_KEY,
    ]);
    const [row] = await q<{ fails: number; lock_until: number }>(
      `select fails, lock_until from auth_fails where ip = $1 for update`,
      [GLOBAL_KEY],
    );
    if (Number(row.lock_until) > now) return true;
    const fails = row.fails + 1;
    await q(`update auth_fails set fails = $2, lock_until = $3 where ip = $1`, [
      GLOBAL_KEY,
      fails >= MAX_FAILS ? 0 : fails,
      fails >= MAX_FAILS ? now + LOCK_MS : row.lock_until,
    ]);
    return false;
  });
  if (locked) {
    return { ok: false, status: 429, error: "יותר מדי ניסיונות. נסו שוב בעוד כמה דקות" };
  }
  if (pin && safeEq(pin, envPin)) {
    await sql(`update auth_fails set fails = greatest(fails - 1, 0) where ip = $1`, [GLOBAL_KEY]);
    return { ok: true };
  }
  return { ok: false, status: 401, error: "קוד מנחה שגוי" };
}
