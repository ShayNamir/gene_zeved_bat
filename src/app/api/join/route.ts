import { joinPlayer } from "@/lib/game";
import { json, readJson, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = route(async (req) => {
  const body = await readJson(req, 2000);
  const result = await joinPlayer(typeof body.name === "string" ? body.name : "");
  return json(result, result.ok ? 200 : 409);
});
