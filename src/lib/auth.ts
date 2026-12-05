import { timingSafeEqual } from "node:crypto";
import { tx } from "./db";
import { ensureInit } from "./game";

// Global counter: client IP headers can be forged, so a per-IP lockout is bypassable.
const MAX_FAILS = 5;
const BASE_LOCK_MS = 15 * 60_000;
const MAX_LOCK_MS = 12 * 60 * 60_000;
const GLOBAL_KEY = "*";

function hostPin() {
  return process.env.HOST_PIN?.trim() ?? "";
}

function safeEq(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function lockMs(fails: number) {
  if (fails < MAX_FAILS) return 0;
  const exp = Math.min(fails - MAX_FAILS, 10);
  return Math.min(MAX_LOCK_MS, BASE_LOCK_MS * 2 ** exp);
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
  const match = Boolean(pin) && safeEq(pin, envPin);
  const now = Date.now();

  return tx(async (q) => {
    await q(`insert into auth_fails (ip, fails, lock_until) values ($1, 0, 0) on conflict (ip) do nothing`, [
      GLOBAL_KEY,
    ]);
    const [row] = await q<{ fails: number; lock_until: number }>(
      `select fails, lock_until from auth_fails where ip = $1 for update`,
      [GLOBAL_KEY],
    );
    if (match) {
      if (Number(row.fails) || Number(row.lock_until)) {
        await q(`update auth_fails set fails = 0, lock_until = 0 where ip = $1`, [GLOBAL_KEY]);
      }
      return { ok: true as const };
    }
    const locked = Number(row.lock_until) > now;
    const fails = Number(row.fails) + 1;
    const until = Math.max(Number(row.lock_until), now + lockMs(fails));
    await q(`update auth_fails set fails = $2, lock_until = $3 where ip = $1`, [GLOBAL_KEY, fails, until]);
    if (locked || lockMs(fails) > 0) {
      return { ok: false as const, status: 429, error: "יותר מדי ניסיונות. נסו שוב בעוד כמה דקות" };
    }
    return { ok: false as const, status: 401, error: "קוד מנחה שגוי" };
  });
}
