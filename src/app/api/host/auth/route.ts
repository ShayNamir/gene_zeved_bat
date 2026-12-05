import { pinStatus, verifyHost } from "@/lib/auth";
import { json, readJson, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async () => json(await pinStatus()));

export const POST = route(async (req) => {
  const b = await readJson(req, 2000);
  const pin = String(b.pin ?? "").trim();
  const auth = await verifyHost(req, pin);
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  return json({ ok: true });
});
