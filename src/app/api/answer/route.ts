import { submitAnswer } from "@/lib/game";
import { json, readJson, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = route(async (req) => {
  const b = await readJson(req, 2000);
  const result = await submitAnswer(
    String(b.pid ?? ""),
    String(b.token ?? ""),
    Number(b.q),
    Number(b.choice),
    typeof b.value === "number" ? b.value : undefined,
  );
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ ok: true });
});
