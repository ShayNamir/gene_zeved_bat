import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { sql } from "./db";
import { ensureInit } from "./game";

const MAX_FAILS = 10;
const LOCK_MS = 5 * 60_000;
const verified = new Map<string, string>();

function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
}

function hash(pin: string, salt: string) {
  return scryptSync(pin, salt, 32).toString("hex");
}

function safeEq(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export async function pinStatus() {
  await ensureInit();
  if (process.env.HOST_PIN?.trim()) return { pinSet: true };
  const [g] = await sql<{ pin_hash: string | null }>(`select pin_hash from game where id=1`);
  return { pinSet: !!g?.pin_hash };
}

/** First-run setup: whoever opens /host first on a fresh deployment chooses the PIN. */
export async function setupPin(pin: string): Promise<boolean> {
  await ensureInit();
  if (process.env.HOST_PIN?.trim()) return false;
  const salt = randomBytes(12).toString("hex");
  const rows = await sql(
    `update game set pin_hash=$1, pin_salt=$2 where id=1 and pin_hash is null returning id`,
    [hash(pin, salt), salt],
  );
  return rows.length > 0;
}

async function checkPin(pin: string): Promise<boolean> {
  const envPin = process.env.HOST_PIN?.trim();
  if (envPin) return safeEq(pin, envPin);
  const [g] = await sql<{ pin_hash: string | null; pin_salt: string | null }>(
    `select pin_hash, pin_salt from game where id=1`,
  );
  if (!g?.pin_hash || !g.pin_salt) return false;
  const cacheKey = g.pin_salt + ":" + g.pin_hash;
  if (verified.get(pin) === cacheKey) return true;
  const ok = safeEq(hash(pin, g.pin_salt), g.pin_hash);
  if (ok) verified.set(pin, cacheKey);
  return ok;
}

export type AuthResult = { ok: true } | { ok: false; status: number; error: string };

export async function verifyHost(req: Request, explicitPin?: string): Promise<AuthResult> {
  await ensureInit();
  const pin = (explicitPin ?? req.headers.get("x-host-pin") ?? "").trim();
  const ip = clientIp(req);
  const [lock] = await sql<{ fails: number; lock_until: number }>(
    `select fails, lock_until from auth_fails where ip=$1`,
    [ip],
  );
  if (lock && lock.lock_until > Date.now()) {
    return { ok: false, status: 429, error: "יותר מדי ניסיונות. נסו שוב בעוד כמה דקות" };
  }
  if (pin && (await checkPin(pin))) {
    if (lock) await sql(`delete from auth_fails where ip=$1`, [ip]);
    return { ok: true };
  }
  await sql(
    `insert into auth_fails (ip, fails, lock_until) values ($1, 1, 0)
     on conflict (ip) do update set
       fails = case when auth_fails.fails + 1 >= $2 then 0 else auth_fails.fails + 1 end,
       lock_until = case when auth_fails.fails + 1 >= $2 then $3 else 0 end`,
    [ip, MAX_FAILS, Date.now() + LOCK_MS],
  );
  return { ok: false, status: 401, error: "קוד מנחה שגוי" };
}
