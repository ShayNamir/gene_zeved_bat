import { addReaction } from "@/lib/game";
import { json, readJson, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = route(async (req) => {
  const b = await readJson(req, 1000);
  const r = await addReaction(String(b.pid ?? ""), String(b.token ?? ""), String(b.emoji ?? ""));
  if (!r.ok) return json({ error: r.error }, r.status);
  return json({ ok: true });
});
