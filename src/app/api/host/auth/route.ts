import { pinStatus, setupPin, verifyHost } from "@/lib/auth";
import { json, readJson, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async () => json(await pinStatus()));

export const POST = route(async (req) => {
  const b = await readJson(req, 2000);
  const pin = String(b.pin ?? "").trim();
  if (b.setup) {
    if (pin.length < 4 || pin.length > 64) return json({ error: "הקוד צריך להיות באורך 4 תווים לפחות" }, 400);
    if (await setupPin(pin)) return json({ ok: true });
    return json({ error: "כבר הוגדר קוד מנחה" }, 409);
  }
  const auth = await verifyHost(req, pin);
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  return json({ ok: true });
});
