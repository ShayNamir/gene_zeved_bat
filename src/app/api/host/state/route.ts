import { getHostState } from "@/lib/game";
import { json, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(
  async (req) => {
    const raw = new URL(req.url).searchParams.get("since");
    const since = raw != null && /^\d{1,15}$/.test(raw) ? Number(raw) : null;
    return json(await getHostState(since));
  },
  { host: true },
);
